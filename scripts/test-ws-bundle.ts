import "dotenv/config";
import {
  SystemProgram,
  ComputeBudgetProgram,
  VersionedTransaction,
  TransactionMessage,
  LAMPORTS_PER_SOL,
  PublicKey,
} from "@solana/web3.js";
import { connection } from "../config.js";
import { sellerKeypair, buyerKeypairs } from "../settings.js";
import { sendBloxRouteBundle, createBloxRouteTipInstruction } from "../utils/bloxroute.js";
import bs58 from "bs58";

async function main() {
  const payer = sellerKeypair;
  const buyer = buyerKeypairs[0]!;
  const { blockhash } = await connection.getLatestBlockhash("confirmed");

  // Tx1: simple transfer from seller to buyer (no tip)
  const tx1 = build(payer, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 50_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
    SystemProgram.transfer({
      fromPubkey: payer.publicKey,
      toPubkey: buyer.publicKey,
      lamports: 100,
    }),
  ], blockhash, [payer]);

  // Tx2: transfer from buyer + BloxRoute tip (last tx)
  const tx2 = build(buyer, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 50_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
    SystemProgram.transfer({
      fromPubkey: buyer.publicKey,
      toPubkey: payer.publicKey,
      lamports: 100,
    }),
    createBloxRouteTipInstruction(buyer.publicKey),
  ], blockhash, [buyer]);

  console.log("Tx1 sig:", bs58.encode(tx1.signatures[0]!));
  console.log("Tx2 sig:", bs58.encode(tx2.signatures[0]!));

  // Simulate
  for (const [label, tx] of [["Tx1", tx1], ["Tx2", tx2]] as const) {
    const sim = await connection.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed" });
    console.log(`${label} sim:`, sim.value.err ? "FAILED " + JSON.stringify(sim.value.err) : "OK");
  }

  // Send via WebSocket bundle
  console.log("\nSending via WS PostSubmitBatch...");
  try {
    const result = await sendBloxRouteBundle([tx1, tx2]);
    console.log("Result:", JSON.stringify(result, null, 2));

    const sigs = [tx1, tx2].map((tx) => bs58.encode(tx.signatures[0]!));
    console.log("\nWaiting 10s...");
    await new Promise((r) => setTimeout(r, 10000));
    const statuses = await connection.getSignatureStatuses(sigs);
    for (let i = 0; i < sigs.length; i++) {
      const s = statuses.value?.[i];
      console.log(`Tx${i + 1}: found=${s !== null} err=${JSON.stringify(s?.err)} conf=${s?.confirmationStatus}`);
    }
  } catch (err) {
    console.error("Bundle failed:", err);
  }
}

function build(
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
