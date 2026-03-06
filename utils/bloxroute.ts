import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import { VersionedTransaction } from "@solana/web3.js";

const BLOXROUTE_URL =
  process.env.BLOXROUTE_URL || "https://ny.solana.dex.blxrbdn.com";
const BLOXROUTE_TIP_LAMPORTS = Number(
  process.env.BLOXROUTE_TIP_LAMPORTS ?? "1000000"
); // 0.001 SOL minimum per BloxRoute docs

/** BloxRoute tip accounts (rotate to reduce contention) */
const BLOXROUTE_TIP_ACCOUNTS = [
  "HWEoBxYs7ssKuudEjzjmpfJVX7Dvi7wescFsVx2L5yoY",
  // Add more from docs.bloxroute.com if available
].map((s) => new PublicKey(s));

/**
 * Get a BloxRoute tip account.
 */
export function getBloxRouteTipAccount(): PublicKey {
  return BLOXROUTE_TIP_ACCOUNTS[
    Math.floor(Math.random() * BLOXROUTE_TIP_ACCOUNTS.length)
  ]!;
}

/**
 * Create instruction to tip BloxRoute (SOL transfer to tip account).
 * Tip MUST be in the last transaction of the bundle.
 */
export function createBloxRouteTipInstruction(
  payer: PublicKey,
  lamports: number = BLOXROUTE_TIP_LAMPORTS
): TransactionInstruction {
  const tipAccount = getBloxRouteTipAccount();
  return SystemProgram.transfer({
    fromPubkey: payer,
    toPubkey: tipAccount,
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

/**
 * Send a bundle of signed transactions to BloxRoute.
 * Returns full response for debugging.
 */
export async function sendBloxRouteBundle(
  signedTxs: VersionedTransaction[]
): Promise<BloxRouteBundleResult> {
  const entries = signedTxs.map((tx) => ({
    transaction: {
      content: Buffer.from(tx.serialize()).toString("base64"),
    },
  }));

  const url = `${BLOXROUTE_URL}/api/v2/submit-batch`;
  const body = { entries };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const auth = process.env.BLOXROUTE_AUTH_HEADER;
  if (!auth) {
    throw new Error("BLOXROUTE_AUTH_HEADER must be set for BloxRoute submission");
  }
  headers["Authorization"] = auth;

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { _raw: text };
  }

  if (!res.ok) {
    console.error("BloxRoute response (failed):", JSON.stringify(data, null, 2));
    throw new Error(`BloxRoute submit-batch failed ${res.status}: ${text}`);
  }

  const parsed = data as {
    transactions?: BloxRouteTxResult[];
    error?: string;
  };
  if (parsed.error) {
    console.error("BloxRoute response:", JSON.stringify(data, null, 2));
    throw new Error(`BloxRoute error: ${parsed.error}`);
  }

  return {
    transactions: parsed.transactions ?? [],
    raw: data,
  };
}
