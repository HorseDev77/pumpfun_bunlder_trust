import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  VersionedTransaction,
} from "@solana/web3.js";

const BLOXROUTE_AUTH_HEADER = process.env.BLOXROUTE_AUTH_HEADER?.trim() || "";
const BLOXROUTE_TIP_LAMPORTS = Number(
  process.env.BLOXROUTE_TIP_LAMPORTS ?? "1000000"
);

const BLOXROUTE_REGIONAL_URL =
  (process.env.BLOXROUTE_URL?.trim() || "http://ny.solana.dex.blxrbdn.com")
    .replace(/^https:/, "http:");
const BLOXROUTE_GLOBAL_URL = "http://global.solana.dex.blxrbdn.com";

const BLOXROUTE_TIP_ACCOUNT = new PublicKey(
  "HWEoBxYs7ssKuudEjzjmpfJVX7Dvi7wescFsVx2L5yoY"
);

export function createBloxRouteTipInstruction(
  payer: PublicKey,
  lamports: number = BLOXROUTE_TIP_LAMPORTS
): TransactionInstruction {
  return SystemProgram.transfer({
    fromPubkey: payer,
    toPubkey: BLOXROUTE_TIP_ACCOUNT,
    lamports,
  });
}

export type BloxRouteTxResult = {
  signature: string;
  submitted: boolean;
  [k: string]: unknown;
};

export type BloxRouteBundleResult = {
  transactions: BloxRouteTxResult[];
  raw: unknown;
};

async function postBundle(
  url: string,
  body: string,
  label: string
): Promise<BloxRouteBundleResult> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: BLOXROUTE_AUTH_HEADER,
    },
    body,
  });

  const text = await res.text();
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`[${label}] non-JSON response (${res.status}): ${text.slice(0, 300)}`);
  }

  if (!res.ok) {
    throw new Error(`[${label}] HTTP ${res.status}: ${JSON.stringify(parsed)}`);
  }

  if (parsed.error) {
    throw new Error(`[${label}] error: ${JSON.stringify(parsed.error)}`);
  }

  const transactions: BloxRouteTxResult[] = [];
  if (parsed.transactions) {
    for (const t of parsed.transactions) {
      transactions.push({
        signature: t.signature ?? "",
        submitted: t.submitted ?? false,
      });
    }
  }

  return { transactions, raw: parsed };
}

/**
 * Send bundle via BloxRoute HTTP POST /api/v2/submit-batch.
 * Submits to both regional and global endpoints in parallel (first success wins).
 * Uses HTTP (not HTTPS) per BloxRoute docs for best performance.
 */
export async function sendBloxRouteBundle(
  signedTxs: VersionedTransaction[]
): Promise<BloxRouteBundleResult> {
  if (!BLOXROUTE_AUTH_HEADER) {
    throw new Error("BLOXROUTE_AUTH_HEADER must be set in .env");
  }

  const entries = signedTxs.map((tx) => ({
    transaction: {
      content: Buffer.from(tx.serialize()).toString("base64"),
    },
    skipPreFlight: true,
  }));

  const body = JSON.stringify({
    entries,
    submitStrategy: "P_SUBMIT_ALL",
    useBundle: true,
    frontRunningProtection: true,
  });

  const regionalUrl = `${BLOXROUTE_REGIONAL_URL.replace(/\/$/, "")}/api/v2/submit-batch`;
  const globalUrl = `${BLOXROUTE_GLOBAL_URL}/api/v2/submit-batch`;

  console.log(`BloxRoute submit-batch (${signedTxs.length} txs):`);
  console.log(`  Regional: ${regionalUrl}`);
  console.log(`  Global:   ${globalUrl}`);

  const results = await Promise.allSettled([
    postBundle(regionalUrl, body, "regional"),
 //   postBundle(globalUrl, body, "global"),
  ]);

  for (const [i, r] of results.entries()) {
    const label = i === 0 ? "regional" : "global";
    if (r.status === "fulfilled") {
      console.log(`  ${label}: ${r.value.transactions.length} txs submitted`);
    } else {
      console.warn(`  ${label}: failed - ${r.reason?.message ?? r.reason}`);
    }
  }

  const first = results.find((r) => r.status === "fulfilled");
  if (!first || first.status !== "fulfilled") {
    const errors = results
      .filter((r): r is PromiseRejectedResult => r.status === "rejected")
      .map((r) => r.reason?.message ?? String(r.reason));
    throw new Error(`Both BloxRoute endpoints failed:\n  ${errors.join("\n  ")}`);
  }

  return first.value;
}
