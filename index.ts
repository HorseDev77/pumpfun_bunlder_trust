import "dotenv/config";
import {
  PublicKey,
  ComputeBudgetProgram,
  LAMPORTS_PER_SOL,
  VersionedTransaction,
  TransactionMessage,
  TransactionInstruction,
  Keypair,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
} from "@solana/spl-token";
import { connection } from "./config.js";
import {
  SLIPPAGE,
  PRIORITY_FEE,
  COMPUTE_UNITS,
  BUY_SOL_COST_MULTIPLIER,
} from "./constants.js";
import {
  MINT_ADDRESS,
  sellerKeypair,
  buyerKeypairs,
  NUM_BUYERS,
  BUYER_RATIOS,
  EXTRA_PERCENT,
  EXTRA_SOL_BUFFER,
} from "./settings.js";
import { splitAmountRandomly, splitAmountByRatios } from "./utils/split.js";
import {
  fetchBondingCurveState,
  fetchBondingCurveStateForBuy,
  getSellInstructions,
  getCloseSellerAtaInstruction,
  estimateBuySolAmounts,
} from "./utils/pumpSwap.js";
import {
  getBuyInstructionsForMethod,
  ROUTING_BUY_METHODS,
  NUM_ROUTING_BUY_METHODS,
} from "./utils/buyMethods.js";
import bs58 from "bs58";
import BN from "bn.js";
import {
  createJitoTipInstruction,
  sendJitoBundle,
  waitForBundleConfirmation,
} from "./utils/jito.js";

/**
 * Locally simulate bonding curve state after a sell (constant product: k = vSol * vToken).
 * Returns a cloned bondingCurve with updated reserves.
 */
function simulateSellOnCurve(bc: any, tokenAmount: BN): any {
  const vSol = new BN(bc.virtualSolReserves.toString());
  const vToken = new BN(bc.virtualTokenReserves.toString());
  const k = vSol.mul(vToken);
  const newVToken = vToken.add(tokenAmount);
  const newVSol = k.div(newVToken);
  const solOut = vSol.sub(newVSol);
  return {
    ...bc,
    virtualSolReserves: newVSol,
    virtualTokenReserves: newVToken,
    realSolReserves: new BN(bc.realSolReserves.toString()).sub(solOut),
    realTokenReserves: new BN(bc.realTokenReserves.toString()).add(tokenAmount),
  };
}

/**
 * Locally simulate bonding curve state after a buy.
 */
function simulateBuyOnCurve(bc: any, tokenAmount: BN): any {
  const vSol = new BN(bc.virtualSolReserves.toString());
  const vToken = new BN(bc.virtualTokenReserves.toString());
  const k = vSol.mul(vToken);
  const newVToken = vToken.sub(tokenAmount);
  const newVSol = k.div(newVToken);
  const solCost = newVSol.sub(vSol);
  return {
    ...bc,
    virtualSolReserves: newVSol,
    virtualTokenReserves: newVToken,
    realSolReserves: new BN(bc.realSolReserves.toString()).add(solCost),
    realTokenReserves: new BN(bc.realTokenReserves.toString()).sub(tokenAmount),
  };
}

const PRESIMULATE = process.env.PRESIMULATE === "1" || process.env.PRESIMULATE === "true";

function getTxSignature(tx: VersionedTransaction): string {
  return bs58.encode(tx.signatures[0]!);
}

/** Build bundle structure: [tx1 sell+close, ...buyTxs]. Jito tip in last tx. One buy per tx. */
function getBundleLayout(numBuyers: number): { buysPerTx: number[] } {
  return { buysPerTx: Array.from({ length: numBuyers }, () => 1) };
}

/** Recipe to build one tx from a blockhash (so we can rebuild with fresh blockhash before submit). */
type TxRecipe = {
  instructions: TransactionInstruction[];
  payerKey: PublicKey;
  signers: Keypair[];
};

function buildTxsFromRecipes(
  recipes: TxRecipe[],
  blockhash: string
): VersionedTransaction[] {
  return recipes.map(({ instructions, payerKey, signers }) => {
    const msg = new TransactionMessage({
      instructions,
      payerKey,
      recentBlockhash: blockhash,
    }).compileToV0Message();
    const vTx = new VersionedTransaction(msg);
    vTx.sign(signers);
    return vTx;
  });
}

async function main() {
  const mint = new PublicKey(MINT_ADDRESS);
  const seller = sellerKeypair;

  // Pump uses allowOwnerOffCurve=true for token accounts (bonding curve format)
  const sellerAta = getAssociatedTokenAddressSync(
    mint,
    seller.publicKey,
    true,
    TOKEN_2022_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  let balance: bigint;
  try {
    const account = await getAccount(connection, sellerAta, "confirmed", TOKEN_2022_PROGRAM_ID);
    balance = account.amount;
  } catch (err) {
    console.error("Seller has no token account or balance for mint:", MINT_ADDRESS, err);
    process.exit(1);
  }

  if (balance <= BigInt(0)) {
    console.log("Seller has no tokens to sell. Exiting.");
    process.exit(0);
  }

  const state = await fetchBondingCurveState(mint, seller.publicKey);

  if (state.bondingCurve.complete) {
    console.error(
      "BondingCurveComplete: The token has graduated to Raydium. Cannot sell on Pump.fun."
    );
    process.exit(1);
  }

  let parts: bigint[];
  if (BUYER_RATIOS) {
    parts = splitAmountByRatios(balance, BUYER_RATIOS);
  } else {
    parts = splitAmountRandomly(balance, NUM_BUYERS);
  }

  // Optional: add extra tokens per buyer from curve (% of supply, not from seller)
  let extraPerBuyer = BigInt(0);
  if (EXTRA_PERCENT > 0) {
    const supply = BigInt(state.bondingCurve.tokenTotalSupply.toString());
    extraPerBuyer = (supply * BigInt(Math.floor(EXTRA_PERCENT * 1e4))) / BigInt(1e6);
    parts = parts.map((p) => p + extraPerBuyer);
  }

  const sellAmount = balance;
  console.log(
    `Selling ${sellAmount.toString()} tokens, split into ${NUM_BUYERS} buys:`,
    parts.map((p) => p.toString())
  );
  if (EXTRA_PERCENT > 0) {
    console.log(
      `  (+ ${EXTRA_PERCENT}% of supply from curve per buyer, not from seller)`
    );
  }

  const estimates = estimateBuySolAmounts(
    parts,
    state.global,
    state.bondingCurve,
    BUY_SOL_COST_MULTIPLIER
  );

  // Check buyer balances before proceeding
  const ATA_RENT = 2_100_000;
  const TX_OVERHEAD = 200_000;
  let insufficientBuyers = false;
  console.log("\nBuyer balance check:");
  for (let i = 0; i < NUM_BUYERS; i++) {
    const buyer = buyerKeypairs[i]!;
    const bal = await connection.getBalance(buyer.publicKey);
    const needed = Number(estimates[i]) + ATA_RENT + TX_OVERHEAD + EXTRA_SOL_BUFFER;
    const ok = bal >= needed;
    if (!ok) insufficientBuyers = true;
    console.log(
      `  Buyer ${i + 1} (${buyer.publicKey.toBase58().slice(0, 8)}): ${(bal / LAMPORTS_PER_SOL).toFixed(6)} SOL` +
      ` (need ~${(needed / LAMPORTS_PER_SOL).toFixed(6)})${ok ? " ✓" : " ✗ INSUFFICIENT"}`
    );
  }
  if (insufficientBuyers) {
    console.error("\nBuyers don't have enough SOL. Run: npx tsx scripts/distribute-sol.ts");
    process.exit(1);
  }

  if (PRESIMULATE) {
    console.log("\nPresimulation (rough est. at current curve; curve shifts after sell):");
    estimates.forEach((lamports, i) => {
      console.log(`  Buyer ${i + 1}: ~${(Number(lamports) / LAMPORTS_PER_SOL).toFixed(6)} SOL`);
    });
    if (EXTRA_SOL_BUFFER > 0) {
      console.log(`  (+ ${EXTRA_SOL_BUFFER} lamports buffer per buy)`);
    }
  }

  const microLamports = Math.floor(
    ((PRIORITY_FEE * LAMPORTS_PER_SOL - 5000) * 1e6) / COMPUTE_UNITS
  );
  console.log(`Priority fee: ${PRIORITY_FEE} SOL = ${microLamports} microLamports/CU`);
  console.log(`Jito tip: ${Number(process.env.JITO_TIP_LAMPORTS ?? 1000000) / LAMPORTS_PER_SOL} SOL (in last tx)`);

  let { blockhash } = await connection.getLatestBlockhash("confirmed");

  const recipes: TxRecipe[] = [];

  // Tx1: compute + jito tip + sell + close
  const tx1Instructions: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    createJitoTipInstruction(seller.publicKey),
    ...(await getSellInstructions(seller, mint, sellAmount, SLIPPAGE, state)),
    getCloseSellerAtaInstruction(seller.publicKey, mint),
  ];
  recipes.push({
    instructions: tx1Instructions,
    payerKey: seller.publicKey,
    signers: [seller],
  });

  // Fetch base state once, then simulate sell + each buy locally so that
  // each successive buy tx uses the correct post-sell, post-prior-buys price.
  const buyState = await fetchBondingCurveStateForBuy(mint, buyerKeypairs[0]!.publicKey);
  if (buyState.bondingCurve.complete) {
    console.error("Bonding curve completed. Aborting.");
    process.exit(1);
  }

  // Simulate sell effect on the bonding curve
  let simCurve = simulateSellOnCurve(buyState.bondingCurve, new BN(sellAmount.toString()));
  console.log("  Post-sell simulated price (vSol/vToken):",
    (Number(simCurve.virtualSolReserves.toString()) / Number(simCurve.virtualTokenReserves.toString())).toExponential(4));

  const layout = getBundleLayout(NUM_BUYERS);
  let buyerIdx = 0;

  for (let txIdx = 0; txIdx < layout.buysPerTx.length; txIdx++) {
    const buysInThisTx = layout.buysPerTx[txIdx]!;
    const firstBuyerInTx = buyerKeypairs[buyerIdx]!;

    const txInstructions: TransactionInstruction[] = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    ];

    const methodIndex = Math.floor(Math.random() * NUM_ROUTING_BUY_METHODS);
    const methodName = ROUTING_BUY_METHODS[methodIndex];
    console.log(`  Tx${txIdx + 2} using buy method: ${methodName} (random index ${methodIndex})`);

    const signers: Keypair[] = [];
    const context = {
      global: buyState.global,
      bondingCurveAccountInfo: buyState.bondingCurveAccountInfo,
      bondingCurve: simCurve,
    };
    for (let i = 0; i < buysInThisTx; i++) {
      const buyer = buyerKeypairs[buyerIdx]!;
      signers.push(buyer);
      const buyIxs = await getBuyInstructionsForMethod(
        methodIndex,
        buyer,
        mint,
        parts[buyerIdx]!,
        SLIPPAGE,
        context,
        BUY_SOL_COST_MULTIPLIER,
        EXTRA_SOL_BUFFER
      );
      txInstructions.push(...buyIxs);

      // Advance simulated curve so the next buy sees the price impact of this buy
      simCurve = simulateBuyOnCurve(simCurve, new BN(parts[buyerIdx]!.toString()));
      buyerIdx++;
    }

    recipes.push({
      instructions: txInstructions,
      payerKey: firstBuyerInTx.publicKey,
      signers,
    });
  }

  // --- Simulate all txs first ---
  console.log(`\nRecipes: ${recipes.length} (expect ${NUM_BUYERS + 1})`);
  recipes.forEach((r, i) => console.log(`  Recipe ${i}: ${r.instructions.length} instructions, payer=${r.payerKey.toBase58().slice(0, 8)}`));
  const allTxsSim = buildTxsFromRecipes(recipes, blockhash);
  console.log("\nSimulating each tx before send...");
  for (let i = 0; i < allTxsSim.length; i++) {
    const sim = await connection.simulateTransaction(allTxsSim[i]!, {
      sigVerify: false,
      commitment: "confirmed",
    });
    const err = sim.value.err;
    const label = i === 0 ? "Tx1 (sell+close)" : `Tx${i + 1} (buy)`;
    if (err) {
      console.error(`  ${label}: SIMULATION FAILED -`, JSON.stringify(err, null, 2));
      if (sim.value.logs) {
        console.error("  Logs:", sim.value.logs.slice(-5).join("\n    "));
      }
      console.error("Aborting - fix simulation errors before submitting.");
      process.exit(1);
    }
    const units = sim.value.unitsConsumed;
    console.log(`  ${label}: OK${units != null ? ` (${units} CU)` : ""}`);
  }

  // --- Send all txs as one Jito bundle ---
  const latestBh = await connection.getLatestBlockhash("confirmed");
  const bundleTxs = buildTxsFromRecipes(recipes, latestBh.blockhash);
  const sigs = bundleTxs.map((t) => getTxSignature(t));

  console.log("\n=== Sending bundle via Jito ===");
  console.log("Blockhash:", latestBh.blockhash);
  sigs.forEach((sig, i) => {
    const label = i === 0 ? "sell+close" : "buy";
    console.log(`  Tx${i + 1} (${label}): ${sig}`);
  });

  const { bundleId } = await sendJitoBundle(bundleTxs);
  console.log(`Bundle sent. bundleId=${bundleId}`);
  console.log(`Jito explorer: https://explorer.jito.wtf/bundle/${bundleId}`);

  console.log("\nWaiting for bundle confirmation...");
  const result = await waitForBundleConfirmation(bundleId);

  if (result.status === "Landed") {
    console.log(`Bundle LANDED in slot ${result.landedSlot ?? "?"}`);
  } else if (result.status === "Failed") {
    console.error("Bundle FAILED.");
  } else {
    console.warn(`Bundle status: ${result.status}`);
  }

  console.log("\nSolscan links:");
  sigs.forEach((sig, i) => {
    const label = i === 0 ? "sell+close" : "buy";
    console.log(`  Tx${i + 1} (${label}): https://solscan.io/tx/${sig}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
