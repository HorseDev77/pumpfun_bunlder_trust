import "dotenv/config";
import {
  PublicKey,
  ComputeBudgetProgram,
  LAMPORTS_PER_SOL,
  VersionedTransaction,
  TransactionMessage,
  TransactionInstruction,
  Keypair,
  SystemProgram,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
} from "@solana/spl-token";
import { connection } from "../config.js";
import { SLIPPAGE, COMPUTE_UNITS, BUY_SOL_COST_MULTIPLIER } from "../constants.js";
import {
  MINT_ADDRESS,
  sellerKeypair,
  buyerKeypairs,
  BUYER_RATIOS,
  EXTRA_SOL_BUFFER,
} from "../settings.js";
import { splitAmountByRatios } from "../utils/split.js";
import {
  fetchBondingCurveState,
  fetchBondingCurveStateForBuy,
  getSellInstructions,
  getCloseSellerAtaInstruction,
} from "../utils/pumpSwap.js";
import {
  getBuyInstructionsForMethod,
  ROUTING_BUY_METHODS,
  NUM_ROUTING_BUY_METHODS,
} from "../utils/buyMethods.js";
import bs58 from "bs58";

const BLOXROUTE_URL = process.env.BLOXROUTE_URL || "https://ny.solana.dex.blxrbdn.com";
const AUTH = process.env.BLOXROUTE_AUTH_HEADER!;
const TIP_ACCOUNT = new PublicKey("HWEoBxYs7ssKuudEjzjmpfJVX7Dvi7wescFsVx2L5yoY");
const TIP_LAMPORTS = Number(process.env.BLOXROUTE_TIP_LAMPORTS ?? "1000000");

function buildAndSign(payer: Keypair, ixs: TransactionInstruction[], blockhash: string, signers: Keypair[]) {
  const msg = new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign(signers);
  return tx;
}

function tipIx(payer: PublicKey) {
  return SystemProgram.transfer({ fromPubkey: payer, toPubkey: TIP_ACCOUNT, lamports: TIP_LAMPORTS });
}

async function submitBatch(txs: VersionedTransaction[], label: string) {
  const entries = txs.map((tx) => ({ transaction: { content: Buffer.from(tx.serialize()).toString("base64") } }));
  const sigs = txs.map((tx) => bs58.encode(tx.signatures[0]!));

  // Try multiple parameter combinations
  const variants = [
    { label: "plain", body: { entries } },
    { label: "P_SUBMIT_ALL", body: { entries, submitStrategy: "P_SUBMIT_ALL" } },
    { label: "useStakedRPCs", body: { entries, useStakedRPCs: true, frontRunningProtection: false } },
  ];

  for (const v of variants) {
    console.log(`\n[${label}] submit-batch with ${v.label}...`);
    const res = await fetch(`${BLOXROUTE_URL}/api/v2/submit-batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: AUTH },
      body: JSON.stringify(v.body),
    });
    const text = await res.text();
    console.log(`  Status: ${res.status}`);
    console.log(`  Response: ${text.slice(0, 300)}`);

    if (res.ok) {
      console.log("  Waiting 8s...");
      await new Promise((r) => setTimeout(r, 8000));
      const statuses = await connection.getSignatureStatuses(sigs);
      for (let i = 0; i < sigs.length; i++) {
        const s = statuses.value?.[i];
        console.log(`  Tx${i + 1}: found=${s !== null} err=${JSON.stringify(s?.err)} conf=${s?.confirmationStatus}`);
      }
      const allFound = statuses.value?.every((s) => s !== null);
      if (allFound) {
        console.log(`  SUCCESS with ${v.label}!`);
        return true;
      }
    }
  }
  return false;
}

async function main() {
  const mint = new PublicKey(MINT_ADDRESS);
  const seller = sellerKeypair;
  const state = await fetchBondingCurveState(mint, seller.publicKey);
  const sellerAta = getAssociatedTokenAddressSync(mint, seller.publicKey, true, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
  const ataData = await getAccount(connection, sellerAta, "confirmed", TOKEN_2022_PROGRAM_ID);
  const sellAmount = ataData.amount;
  const parts = splitAmountByRatios(sellAmount, BUYER_RATIOS!);
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const microLamports = 100_000;

  // === Test 1: Single Pump sell tx in submit-batch ===
  console.log("=== Test 1: Single Pump sell tx via submit-batch ===");
  const sellTx = buildAndSign(seller, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    ...(await getSellInstructions(seller, mint, sellAmount, SLIPPAGE, state)),
    getCloseSellerAtaInstruction(seller.publicKey, mint),
    tipIx(seller.publicKey),
  ], blockhash, [seller]);

  const sim1 = await connection.simulateTransaction(sellTx, { sigVerify: false, commitment: "confirmed" });
  console.log("Sim:", sim1.value.err ? "FAILED " + JSON.stringify(sim1.value.err) : "OK");

  const landed1 = await submitBatch([sellTx], "test1-sell-only");
  if (landed1) {
    console.log("\nSell tx landed via submit-batch! Issue is with multi-tx sequential execution.");
    return;
  }

  // === Test 2: Single Pump buy tx in submit-batch ===
  console.log("\n=== Test 2: Single Pump buy tx via submit-batch ===");
  const buyer = buyerKeypairs[0]!;
  const buyState = await fetchBondingCurveStateForBuy(mint, buyer.publicKey);
  const buyIxs = await getBuyInstructionsForMethod(
    1, buyer, mint, parts[0]!, SLIPPAGE,
    { global: buyState.global, bondingCurveAccountInfo: buyState.bondingCurveAccountInfo, bondingCurve: buyState.bondingCurve },
    BUY_SOL_COST_MULTIPLIER, EXTRA_SOL_BUFFER
  );
  const buyTx = buildAndSign(buyer, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    tipIx(buyer.publicKey),
    ...buyIxs,
  ], blockhash, [buyer]);

  const sim2 = await connection.simulateTransaction(buyTx, { sigVerify: false, commitment: "confirmed" });
  console.log("Sim:", sim2.value.err ? "FAILED " + JSON.stringify(sim2.value.err) : "OK");

  const landed2 = await submitBatch([buyTx], "test2-buy-only");
  if (landed2) {
    console.log("\nBuy tx landed via submit-batch! Issue is specifically with sell+buy combo or multi-tx.");
  } else {
    console.log("\nNeither sell nor buy lands via submit-batch. submit-batch is broken for Pump.fun txs.");
  }
}

main().catch(console.error);
