import "dotenv/config";
import {
  SystemProgram,
  ComputeBudgetProgram,
  VersionedTransaction,
  TransactionMessage,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import { connection } from "../config.js";
import { sellerKeypair, buyerKeypairs } from "../settings.js";
import bs58 from "bs58";

async function main() {
  const payer = sellerKeypair;
  const buyer1 = buyerKeypairs[0]!;
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const bloxTip = new (await import("@solana/web3.js")).PublicKey(
    "HWEoBxYs7ssKuudEjzjmpfJVX7Dvi7wescFsVx2L5yoY"
  );

  // Tx1: simple transfer from seller
  const tx1 = buildTx(payer, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 50_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
    SystemProgram.transfer({
      fromPubkey: payer.publicKey,
      toPubkey: buyer1.publicKey,
      lamports: 100,
    }),
  ], blockhash, [payer]);

  // Tx2: simple transfer from buyer + tip
  const tx2 = buildTx(buyer1, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 50_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
    SystemProgram.transfer({
      fromPubkey: buyer1.publicKey,
      toPubkey: bloxTip,
      lamports: 1_000_000,
    }),
  ], blockhash, [buyer1]);

  console.log("Tx1 sig:", bs58.encode(tx1.signatures[0]!));
  console.log("Tx2 sig:", bs58.encode(tx2.signatures[0]!));

  // Simulate
  for (const [label, tx] of [["Tx1", tx1], ["Tx2", tx2]] as const) {
    const sim = await connection.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed" });
    console.log(`${label} sim:`, sim.value.err ? "FAILED " + JSON.stringify(sim.value.err) : "OK");
  }

  const entries = [tx1, tx2].map((tx) => ({
    transaction: { content: Buffer.from(tx.serialize()).toString("base64") },
    skipPreFlight: true,
  }));

  const bloxUrl = (process.env.BLOXROUTE_URL || "http://ny.solana.dex.blxrbdn.com").replace(/^https:/, "http:");
  const auth = process.env.BLOXROUTE_AUTH_HEADER!;

  const variants = [
    { label: "bare entries", body: { entries } },
    { label: "useBundle+P_SUBMIT_ALL", body: { entries, useBundle: true, submitStrategy: "P_SUBMIT_ALL", frontRunningProtection: true } },
    { label: "useBundle+frp=false", body: { entries, useBundle: true, submitStrategy: "P_SUBMIT_ALL", frontRunningProtection: false } },
  ];

  for (const v of variants) {
    const { blockhash: fresh } = await connection.getLatestBlockhash("confirmed");
    const freshTx1 = buildTx(payer, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 50_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
      SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: buyer1.publicKey, lamports: 100 }),
    ], fresh, [payer]);
    const freshTx2 = buildTx(buyer1, [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 50_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
      SystemProgram.transfer({ fromPubkey: buyer1.publicKey, toPubkey: bloxTip, lamports: 1_000_000 }),
    ], fresh, [buyer1]);

    const freshEntries = [freshTx1, freshTx2].map((tx) => ({
      transaction: { content: Buffer.from(tx.serialize()).toString("base64") },
      skipPreFlight: true,
    }));
    const body = { ...v.body, entries: freshEntries };

    console.log(`\n=== Test: ${v.label} ===`);
    console.log("Blockhash:", fresh);
    const sigs = [freshTx1, freshTx2].map((tx) => bs58.encode(tx.signatures[0]!));
    console.log("Tx1:", sigs[0]!.slice(0, 20) + "...");
    console.log("Tx2:", sigs[1]!.slice(0, 20) + "...");

    const res = await fetch(`${bloxUrl}/api/v2/submit-batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: auth },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    console.log("Status:", res.status);
    console.log("Response:", text.slice(0, 400));

    console.log("Waiting 12s...");
    await new Promise((r) => setTimeout(r, 12_000));
    const statuses = await connection.getSignatureStatuses(sigs);
    for (let i = 0; i < sigs.length; i++) {
      const s = statuses.value?.[i];
      console.log(`  Tx${i + 1}: found=${s !== null} err=${JSON.stringify(s?.err)} conf=${s?.confirmationStatus}`);
    }
    const allFound = statuses.value?.every((s) => s !== null);
    if (allFound) {
      console.log("  >> LANDED!");
    } else {
      console.log("  >> NOT LANDED");
    }
  }
}

function buildTx(
  payer: import("@solana/web3.js").Keypair,
  ixs: import("@solana/web3.js").TransactionInstruction[],
  blockhash: string,
  signers: import("@solana/web3.js").Keypair[]
) {
  const msg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: ixs,
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign(signers);
  return tx;
}

main().catch(console.error);
