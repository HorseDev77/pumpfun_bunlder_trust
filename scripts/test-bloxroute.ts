import "dotenv/config";
import {
  PublicKey,
  SystemProgram,
  ComputeBudgetProgram,
  VersionedTransaction,
  TransactionMessage,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import { connection } from "../config.js";
import { sellerKeypair } from "../settings.js";
import bs58 from "bs58";

async function main() {
  const payer = sellerKeypair;
  console.log("Payer:", payer.publicKey.toBase58());
  const bal = await connection.getBalance(payer.publicKey);
  console.log("Balance:", bal / LAMPORTS_PER_SOL, "SOL");

  const { blockhash } = await connection.getLatestBlockhash("confirmed");

  // Simple self-transfer (0 lamports) + compute budget
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 50_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
    SystemProgram.transfer({
      fromPubkey: payer.publicKey,
      toPubkey: new PublicKey("HWEoBxYs7ssKuudEjzjmpfJVX7Dvi7wescFsVx2L5yoY"), // BloxRoute tip
      lamports: 1_000_000,
    }),
  ];

  const msg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: ixs,
  }).compileToV0Message();

  const tx = new VersionedTransaction(msg);
  tx.sign([payer]);

  const sig = bs58.encode(tx.signatures[0]!);
  console.log("Signature:", sig);

  // Simulate first
  const sim = await connection.simulateTransaction(tx, {
    sigVerify: false,
    commitment: "confirmed",
  });
  console.log("Simulation:", sim.value.err ? "FAILED" : "OK", sim.value.err);

  // Submit via BloxRoute submit (single tx)
  const bloxUrl = process.env.BLOXROUTE_URL || "https://ny.solana.dex.blxrbdn.com";
  const auth = process.env.BLOXROUTE_AUTH_HEADER!;
  
  const encoded = Buffer.from(tx.serialize()).toString("base64");
  const body = {
    transaction: { content: encoded },
    frontRunningProtection: false,
    useStakedRPCs: true,
  };

  console.log("\nSubmitting single tx to BloxRoute...");
  console.log("URL:", `${bloxUrl}/api/v2/submit`);
  const res = await fetch(`${bloxUrl}/api/v2/submit`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: auth,
    },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  console.log("BloxRoute status:", res.status);
  console.log("BloxRoute response:", text);

  if (res.ok) {
    console.log("\nWaiting 10s to check on-chain...");
    await new Promise((r) => setTimeout(r, 10_000));
    const status = await connection.getSignatureStatus(sig);
    console.log("On-chain status:", JSON.stringify(status.value, null, 2));
    console.log("Solscan:", `https://solscan.io/tx/${sig}`);
  }
}

main().catch(console.error);
