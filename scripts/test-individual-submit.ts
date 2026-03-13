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
import { connection } from "../config.js";
import {
  SLIPPAGE,
  PRIORITY_FEE,
  COMPUTE_UNITS,
  BUY_SOL_COST_MULTIPLIER,
} from "../constants.js";
import {
  MINT_ADDRESS,
  sellerKeypair,
  buyerKeypairs,
  NUM_BUYERS,
  BUYER_RATIOS,
  EXTRA_PERCENT,
  EXTRA_SOL_BUFFER,
} from "../settings.js";
import { splitAmountByRatios } from "../utils/split.js";
import {
  fetchBondingCurveState,
  fetchBondingCurveStateForBuy,
  getSellInstructions,
  getCloseSellerAtaInstruction,
  estimateBuySolAmounts,
} from "../utils/pumpSwap.js";
import {
  getBuyInstructionsForMethod,
  ROUTING_BUY_METHODS,
  NUM_ROUTING_BUY_METHODS,
} from "../utils/buyMethods.js";
import {
  createBloxRouteTipInstruction,
} from "../utils/bloxroute.js";
import bs58 from "bs58";

async function main() {
  const mint = new PublicKey(MINT_ADDRESS);
  const seller = sellerKeypair;
  const state = await fetchBondingCurveState(mint, seller.publicKey);

  // Get seller token balance
  const sellerAta = getAssociatedTokenAddressSync(
    mint, seller.publicKey, true, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID
  );
  const ataData = await getAccount(connection, sellerAta, "confirmed", TOKEN_2022_PROGRAM_ID);
  const sellAmount = ataData.amount;

  // Split
  const parts = splitAmountByRatios(sellAmount, BUYER_RATIOS!);
  console.log("Sell amount:", sellAmount.toString());
  console.log("Parts:", parts.map(p => p.toString()));

  const microLamports = Math.floor(
    ((PRIORITY_FEE * LAMPORTS_PER_SOL - 5000) * 1e6) / COMPUTE_UNITS
  );

  const { blockhash } = await connection.getLatestBlockhash("confirmed");

  // Build Tx1 (sell + close)
  const sellIxs = await getSellInstructions(seller, mint, sellAmount, SLIPPAGE, state);
  const closeIx = getCloseSellerAtaInstruction(seller.publicKey, mint);
  const tx1Ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    ...sellIxs,
    closeIx,
  ];
  const tx1 = buildAndSign(seller, tx1Ixs, blockhash, [seller]);
  console.log("\nTx1 (sell+close) built, sig:", bs58.encode(tx1.signatures[0]!));

  // Simulate Tx1
  const sim1 = await connection.simulateTransaction(tx1, { sigVerify: false, commitment: "confirmed" });
  console.log("Tx1 sim:", sim1.value.err ? "FAILED " + JSON.stringify(sim1.value.err) : `OK (${sim1.value.unitsConsumed} CU)`);

  // Build buy txs
  const buyTxs: { tx: VersionedTransaction; label: string; sig: string }[] = [];
  for (let i = 0; i < NUM_BUYERS; i++) {
    const buyer = buyerKeypairs[i]!;
    const methodIndex = Math.floor(Math.random() * NUM_ROUTING_BUY_METHODS);
    const method = ROUTING_BUY_METHODS[methodIndex];
    const isLast = i === NUM_BUYERS - 1;

    const buyState = await fetchBondingCurveStateForBuy(mint, buyer.publicKey);
    const ixs: TransactionInstruction[] = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
      ...(isLast ? [createBloxRouteTipInstruction(buyer.publicKey)] : []),
    ];

    const buyIxs = await getBuyInstructionsForMethod(
      methodIndex, buyer, mint, parts[i]!, SLIPPAGE,
      { global: buyState.global, bondingCurveAccountInfo: buyState.bondingCurveAccountInfo, bondingCurve: buyState.bondingCurve },
      BUY_SOL_COST_MULTIPLIER, EXTRA_SOL_BUFFER
    );
    ixs.push(...buyIxs);

    const tx = buildAndSign(buyer, ixs, blockhash, [buyer]);
    const sig = bs58.encode(tx.signatures[0]!);
    console.log(`\nTx${i + 2} (${method} buy) built, sig:`, sig);

    const sim = await connection.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed" });
    console.log(`Tx${i + 2} sim:`, sim.value.err ? "FAILED " + JSON.stringify(sim.value.err) : `OK (${sim.value.unitsConsumed} CU)`);

    buyTxs.push({ tx, label: `Tx${i + 2} (${method})`, sig });
  }

  // Now submit EACH transaction individually via submit endpoint
  const bloxUrl = process.env.BLOXROUTE_URL || "https://ny.solana.dex.blxrbdn.com";
  const auth = process.env.BLOXROUTE_AUTH_HEADER!;

  console.log("\n=== Submitting each tx individually to BloxRoute submit ===");
  const allTxs = [
    { tx: tx1, label: "Tx1 (sell)", sig: bs58.encode(tx1.signatures[0]!) },
    ...buyTxs,
  ];

  for (const { tx, label, sig } of allTxs) {
    const encoded = Buffer.from(tx.serialize()).toString("base64");
    const res = await fetch(`${bloxUrl}/api/v2/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: auth },
      body: JSON.stringify({
        transaction: { content: encoded },
        frontRunningProtection: false,
        useStakedRPCs: true,
      }),
    });
    const text = await res.text();
    console.log(`${label}: status=${res.status} response=${text}`);
  }

  console.log("\nWaiting 12s to check...");
  await new Promise((r) => setTimeout(r, 12_000));

  const sigs = allTxs.map((t) => t.sig);
  const statuses = await connection.getSignatureStatuses(sigs);
  for (let i = 0; i < sigs.length; i++) {
    const s = statuses.value?.[i];
    console.log(`${allTxs[i]!.label}: found=${s !== null} err=${JSON.stringify(s?.err)} confirmation=${s?.confirmationStatus}`);
  }
}

function buildAndSign(
  payer: Keypair,
  ixs: TransactionInstruction[],
  blockhash: string,
  signers: Keypair[]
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
