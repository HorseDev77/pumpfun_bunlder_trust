/**
 * Test buy methods individually (axiom, photon).
 * Wallet 1 (first buyer) → axiom, Wallet 2 → photon.
 * By default: simulate then send (real buy). Use --dry-run to only simulate.
 */
import "dotenv/config";
import {
  PublicKey,
  ComputeBudgetProgram,
  VersionedTransaction,
  TransactionMessage,
} from "@solana/web3.js";
import { connection } from "../config.js";
import { SLIPPAGE, PRIORITY_FEE, COMPUTE_UNITS, BUY_SOL_COST_MULTIPLIER } from "../constants.js";
import { MINT_ADDRESS, buyerKeypairs, EXTRA_SOL_BUFFER } from "../settings.js";
import { fetchBondingCurveStateForBuy } from "../utils/pumpSwap.js";
import { getBuyInstructionsForMethod, ROUTING_BUY_METHODS, NUM_ROUTING_BUY_METHODS } from "../utils/buyMethods.js";

const LAMPORTS_PER_SOL = 1e9;

const dryRun = process.argv.includes("--dry-run");
const testTokenAmount = BigInt(
  process.env.TEST_BUY_TOKEN_AMOUNT ?? "100000"
);

async function main() {
  const mint = new PublicKey(MINT_ADDRESS);
  if (buyerKeypairs.length < NUM_ROUTING_BUY_METHODS) {
    console.error(`Need at least ${NUM_ROUTING_BUY_METHODS} buyer wallets (BUYER_PRIVATE_KEYS or wallets.json).`);
    process.exit(1);
  }

  const microLamports = Math.floor(
    ((PRIORITY_FEE * LAMPORTS_PER_SOL - 5000) * 1e6) / COMPUTE_UNITS
  );

  console.log("Mint:", MINT_ADDRESS);
  console.log("Test token amount per buy:", testTokenAmount.toString());
  console.log("Mode:", dryRun ? "SIMULATE only (--dry-run)" : "Simulate then SEND (real buy)");
  console.log("");
  console.log("Methods:", ROUTING_BUY_METHODS.join(", "));
  console.log("---");

  for (let methodIndex = 0; methodIndex < NUM_ROUTING_BUY_METHODS; methodIndex++) {
    const methodName = ROUTING_BUY_METHODS[methodIndex];
    const buyer = buyerKeypairs[methodIndex]!;
    console.log(`\n[${methodName.toUpperCase()}] Wallet ${methodIndex + 1} (${buyer.publicKey.toBase58().slice(0, 8)}...)`);

    const state = await fetchBondingCurveStateForBuy(mint, buyer.publicKey);
    if (state.bondingCurve.complete) {
      console.log("  SKIP: bonding curve completed (graduated to Raydium).");
      continue;
    }

    const context = {
      global: state.global,
      bondingCurveAccountInfo: state.bondingCurveAccountInfo,
      bondingCurve: state.bondingCurve,
    };

    let instructions;
    try {
      instructions = await getBuyInstructionsForMethod(
        methodIndex,
        buyer,
        mint,
        testTokenAmount,
        SLIPPAGE,
        context,
        BUY_SOL_COST_MULTIPLIER,
        EXTRA_SOL_BUFFER
      );
    } catch (err) {
      console.error("  FAIL: getBuyInstructionsForMethod threw:", err);
      continue;
    }

    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const txInstructions = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
      ...instructions,
    ];
    const msg = new TransactionMessage({
      instructions: txInstructions,
      payerKey: buyer.publicKey,
      recentBlockhash: blockhash,
    }).compileToV0Message();
    const vTx = new VersionedTransaction(msg);
    vTx.sign([buyer]);

    const sim = await connection.simulateTransaction(vTx, {
      sigVerify: false,
      commitment: "confirmed",
    });
    const err = sim.value.err;
    if (err) {
      console.error("  SIMULATION FAILED:", JSON.stringify(err, null, 2));
      if (sim.value.logs?.length) {
        console.error("  Logs (last 8):", sim.value.logs.slice(-8).join("\n    "));
      }
      continue;
    }
    console.log("  Simulate: OK", sim.value.unitsConsumed != null ? `(${sim.value.unitsConsumed} CU)` : "");

    if (!dryRun) {
      try {
        const sig = await connection.sendTransaction(vTx, {
          skipPreflight: true,
          maxRetries: 3,
          preflightCommitment: "confirmed",
        });
        console.log("  Sent:", sig);
        console.log("  https://solscan.io/tx/" + sig);
      } catch (sendErr) {
        console.error("  Send FAILED:", sendErr);
      }
    }
  }

  console.log("\nDone.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
