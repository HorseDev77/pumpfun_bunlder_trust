import "dotenv/config";
import {
  PublicKey,
  ComputeBudgetProgram,
  LAMPORTS_PER_SOL,
  VersionedTransaction,
  TransactionMessage,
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
  JITO_TX2_BUY_MULTIPLIER,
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
  getBuyInstructions,
  estimateBuySolAmounts,
} from "./utils/pumpSwap.js";
import bs58 from "bs58";
import {
  createBloxRouteTipInstruction,
  sendBloxRouteBundle,
} from "./utils/bloxroute.js";

const PRESIMULATE = process.env.PRESIMULATE === "1" || process.env.PRESIMULATE === "true";

function getTxSignature(tx: VersionedTransaction): string {
  return bs58.encode(tx.signatures[0]!);
}

/** Build bundle structure: [tx1 sell, ...buyTxs]. BloxRoute tip in last tx. One buy per tx. */
function getBundleLayout(numBuyers: number): { buysPerTx: number[] } {
  return { buysPerTx: Array.from({ length: numBuyers }, () => 1) };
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

  if (PRESIMULATE) {
    const estimates = estimateBuySolAmounts(
      parts,
      state.global,
      state.bondingCurve,
      JITO_TX2_BUY_MULTIPLIER
    );
    console.log(
      "Presimulation (rough est. at current curve; curve shifts after sell):"
    );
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

  const { blockhash } = await connection.getLatestBlockhash("confirmed");

  // Tx1: compute + sell + close (BloxRoute tip goes in last tx)
  const tx1Instructions = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    ...(await getSellInstructions(seller, mint, sellAmount, SLIPPAGE, state)),
    getCloseSellerAtaInstruction(seller.publicKey, mint),
  ];
  const msg1 = new TransactionMessage({
    instructions: tx1Instructions,
    payerKey: seller.publicKey,
    recentBlockhash: blockhash,
  }).compileToV0Message();
  const vTx1 = new VersionedTransaction(msg1);
  vTx1.sign([seller]);
  console.log("Tx1 size:", vTx1.serialize().length);

  const layout = getBundleLayout(NUM_BUYERS);
  const allTxs: VersionedTransaction[] = [vTx1];
  let buyerIdx = 0;

  for (let txIdx = 0; txIdx < layout.buysPerTx.length; txIdx++) {
    const buysInThisTx = layout.buysPerTx[txIdx]!;
    const firstBuyerInTx = buyerKeypairs[buyerIdx]!;
    const buyState = await fetchBondingCurveStateForBuy(
      mint,
      firstBuyerInTx.publicKey
    );
    if (buyState.bondingCurve.complete) {
      console.error("Bonding curve completed. Aborting.");
      process.exit(1);
    }

    const isLastTx = txIdx === layout.buysPerTx.length - 1;
    const txInstructions = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    ];
    if (isLastTx) {
      txInstructions.push(createBloxRouteTipInstruction(firstBuyerInTx.publicKey));
    }

    const signers: typeof buyerKeypairs[0][] = [];
    for (let i = 0; i < buysInThisTx; i++) {
      const buyer = buyerKeypairs[buyerIdx]!;
      signers.push(buyer);
      const buyIxs = await getBuyInstructions(
        buyer,
        mint,
        parts[buyerIdx]!,
        SLIPPAGE,
        buyState.global,
        buyState.bondingCurveAccountInfo,
        buyState.bondingCurve,
        JITO_TX2_BUY_MULTIPLIER,
        EXTRA_SOL_BUFFER
      );
      txInstructions.push(...buyIxs);
      buyerIdx++;
    }

    const msg = new TransactionMessage({
      instructions: txInstructions,
      payerKey: firstBuyerInTx.publicKey,
      recentBlockhash: blockhash,
    }).compileToV0Message();
    const vTx = new VersionedTransaction(msg);
    vTx.sign(signers);
    allTxs.push(vTx);
    console.log(
      `Tx${txIdx + 2} size:`,
      vTx.serialize().length,
      `(${buysInThisTx} buy${buysInThisTx > 1 ? "s" : ""}${isLastTx ? "+tip" : ""})`
    );
  }

  const sigs = allTxs.map((t) => getTxSignature(t));

  console.log("\n--- Transaction signatures (lookup on Solscan) ---");
  console.log("Tx1 (sell+close):", sigs[0]);
  console.log("  https://solscan.io/tx/" + sigs[0]);
  for (let i = 1; i < sigs.length; i++) {
    const tipLabel = i === sigs.length - 1 ? "+tip" : "";
    console.log(`Tx${i + 1} (buys${tipLabel}):  `, sigs[i]);
    console.log("  https://solscan.io/tx/" + sigs[i]);
  }

  console.log("\nSimulating each tx before send...");
  for (let i = 0; i < allTxs.length; i++) {
    const sim = await connection.simulateTransaction(allTxs[i]!, {
      sigVerify: false,
      commitment: "confirmed",
    });
    const err = sim.value.err;
    const label = i === 0 ? "Tx1 (sell+close)" : `Tx${i + 1} (buys${i === allTxs.length - 1 ? "+tip" : ""})`;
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

  console.log("\nSending bundle to BloxRoute...");
  try {
    const result = await sendBloxRouteBundle(allTxs);
    console.log("\n--- BloxRoute bundle result ---");
    console.log(JSON.stringify(result, null, 2));
    if (result.transactions.length > 0) {
      const allSubmitted = result.transactions.every((t) => t.submitted);
      console.log(
        allSubmitted
          ? "BloxRoute accepted all transactions."
          : "Some transactions may have failed (submitted: false)."
      );
    }
    console.log("\nChecking if txs landed on-chain (waiting 5s)...");
    await new Promise((r) => setTimeout(r, 5000));
    const statuses = await connection.getSignatureStatuses(sigs);
    const landed = statuses.value?.map((s, i) => ({
      tx: i + 1,
      sig: sigs[i],
      found: s !== null,
      err: s?.err,
      confirmation: s?.confirmationStatus,
    }));
    console.log("Status:", JSON.stringify(landed, null, 2));
    if (landed?.some((l) => !l.found)) {
      console.log("\nSome txs not yet on-chain. If they don't land, the bundle may have failed.");
    }
    console.log("\nSolscan links:");
    sigs.forEach((sig, i) => console.log(`  Tx${i + 1}:`, "https://solscan.io/tx/" + sig));
  } catch (err) {
    console.error("\n--- Bundle submission failed ---");
    console.error(err);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
