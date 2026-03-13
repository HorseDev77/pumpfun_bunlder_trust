import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";

const JITO_TIP_LAMPORTS = Number(process.env.JITO_TIP_LAMPORTS ?? "1000000");

const JITO_TIP_ACCOUNTS = [
  "96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5",
  "HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe",
  "Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY",
  "ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49",
  "DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh",
  "ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt",
  "DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL",
  "3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT",
].map((s) => new PublicKey(s));

const JITO_ENDPOINTS = [
  "https://mainnet.block-engine.jito.wtf",
  "https://amsterdam.mainnet.block-engine.jito.wtf",
  "https://frankfurt.mainnet.block-engine.jito.wtf",
  "https://ny.mainnet.block-engine.jito.wtf",
  "https://tokyo.mainnet.block-engine.jito.wtf",
  "https://slc.mainnet.block-engine.jito.wtf",
];

export function createJitoTipInstruction(
  payer: PublicKey,
  lamports: number = JITO_TIP_LAMPORTS
): TransactionInstruction {
  const tipAccount = JITO_TIP_ACCOUNTS[Math.floor(Math.random() * JITO_TIP_ACCOUNTS.length)]!;
  return SystemProgram.transfer({
    fromPubkey: payer,
    toPubkey: tipAccount,
    lamports,
  });
}

/**
 * Send bundle via Jito sendBundle JSON-RPC.
 * Uses base64 encoding (recommended by Jito, base58 is deprecated).
 * Submits to all regional endpoints in parallel for maximum landing chance.
 */
export async function sendJitoBundle(
  signedTxs: VersionedTransaction[]
): Promise<{ bundleId: string }> {
  const serialized = signedTxs.map((tx) =>
    bs58.encode(Buffer.from(tx.serialize()))
  );

  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "sendBundle",
    params: [serialized],
  });

  const requests = JITO_ENDPOINTS.map((base) => {
    const url = `${base}/api/v1/bundles`;
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    }).then(async (res) => {
      const data = (await res.json()) as any;
      if (data.error) throw new Error(data.error.message ?? JSON.stringify(data.error));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { url, bundleId: data.result as string };
    });
  });

  console.log(`  Sending to ${JITO_ENDPOINTS.length} Jito endpoints...`);

  const results = await Promise.allSettled(requests);
  let bundleId: string | undefined;

  for (const [i, r] of results.entries()) {
    const label = JITO_ENDPOINTS[i]!.replace("https://", "").replace(".mainnet.block-engine.jito.wtf", "");
    if (r.status === "fulfilled") {
      bundleId = r.value.bundleId;
      console.log(`  ${label}: OK bundle=${bundleId}`);
    } else {
      console.warn(`  ${label}: ${r.reason?.message ?? r.reason}`);
    }
  }

  if (!bundleId) {
    throw new Error("All Jito endpoints rejected the bundle");
  }

  return { bundleId };
}

/**
 * Poll Jito getInflightBundleStatuses until Landed, Failed, or timeout.
 * Returns the final status.
 */
export async function waitForBundleConfirmation(
  bundleId: string,
  timeoutMs: number = 60_000,
  pollIntervalMs: number = 2_000
): Promise<{ status: string; landedSlot?: number }> {
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    for (const base of JITO_ENDPOINTS) {
      try {
        const res = await fetch(`${base}/api/v1/bundles`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "getInflightBundleStatuses",
            params: [[bundleId]],
          }),
        });
        const data = (await res.json()) as any;
        if (data.error) continue;
        const value = data?.result?.value;
        if (!value || value.length === 0) continue;

        const info = value[0];
        const status: string = info.status;
        console.log(`  Bundle status: ${status}${info.landed_slot ? ` (slot ${info.landed_slot})` : ""}`);

        if (status === "Landed") {
          return { status, landedSlot: info.landed_slot };
        }
        if (status === "Failed") {
          return { status };
        }
        break;
      } catch {}
    }

    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }

  console.log("  Bundle status: timed out after", timeoutMs / 1000, "s - checking getBundleStatuses...");

  for (const base of JITO_ENDPOINTS) {
    try {
      const res = await fetch(`${base}/api/v1/bundles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getBundleStatuses",
          params: [[bundleId]],
        }),
      });
      const data = (await res.json()) as any;
      if (data.error) continue;
      const value = data?.result?.value;
      if (value && value.length > 0) {
        const info = value[0];
        return {
          status: info.err?.Ok === null ? "Landed" : "Failed",
          landedSlot: info.slot,
        };
      }
    } catch {}
  }

  return { status: "Unknown" };
}
