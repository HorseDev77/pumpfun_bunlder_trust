import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import { VersionedTransaction } from "@solana/web3.js";

// BLOCKENGINE_URL (e.g. frankfurt.mainnet.block-engine.jito.wtf) or JITO_BLOCK_ENGINE_URL
const rawBlockEngine = process.env.BLOCKENGINE_URL || process.env.JITO_BLOCK_ENGINE_URL || "";
const JITO_BLOCK_ENGINE_URL = rawBlockEngine
  ? rawBlockEngine.startsWith("http")
    ? rawBlockEngine.replace(/\/$/, "")
    : `https://${rawBlockEngine.replace(/\/$/, "")}`
  : "https://mainnet.block-engine.jito.wtf";

// JITO_FEE in SOL (e.g. 0.0002) or JITO_TIP_LAMPORTS in lamports
const jitoFeeSol = process.env.JITO_FEE ? parseFloat(process.env.JITO_FEE) : NaN;
const JITO_TIP_LAMPORTS = !isNaN(jitoFeeSol) && jitoFeeSol > 0
  ? Math.round(jitoFeeSol * LAMPORTS_PER_SOL)
  : Number(process.env.JITO_TIP_LAMPORTS ?? "10000"); // 0.00001 SOL default

/** Jito tip accounts (static, from docs) */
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

/**
 * Get a random Jito tip account to reduce contention.
 */
export function getJitoTipAccount(): PublicKey {
  return JITO_TIP_ACCOUNTS[Math.floor(Math.random() * JITO_TIP_ACCOUNTS.length)]!;
}

/**
 * Create instruction to tip Jito (SOL transfer to tip account).
 */
export function createJitoTipInstruction(
  payer: PublicKey,
  lamports: number = JITO_TIP_LAMPORTS
): TransactionInstruction {
  const tipAccount = getJitoTipAccount();
  return SystemProgram.transfer({
    fromPubkey: payer,
    toPubkey: tipAccount,
    lamports,
  });
}

/**
 * Send a bundle of signed transactions to Jito.
 * Returns bundle_id from response header or the first tx signature.
 */
export async function sendJitoBundle(
  signedTxs: VersionedTransaction[]
): Promise<{ bundleId?: string; signatures: string[] }> {
  const serialized = signedTxs.map((tx) =>
    Buffer.from(tx.serialize()).toString("base64")
  );

  const url = `${JITO_BLOCK_ENGINE_URL}/api/v1/bundles`;
  const body = {
    jsonrpc: "2.0",
    id: 1,
    method: "sendBundle",
    params: [serialized, { encoding: "base64" }],
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const auth = process.env.JITO_AUTH_UUID;
  if (auth) {
    headers["x-jito-auth"] = auth;
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Jito sendBundle failed ${res.status}: ${text}`);
  }

  const data = (await res.json()) as {
    result?: string | { value?: string[] };
    error?: { message: string };
  };
  if (data.error) {
    throw new Error(`Jito error: ${data.error.message}`);
  }

  const result = data.result;
  const bundleId =
    typeof result === "string" ? result : undefined;
  const signatures =
    typeof result === "object" && Array.isArray(result?.value)
      ? (result.value as string[])
      : [];

  return { bundleId, signatures };
}
