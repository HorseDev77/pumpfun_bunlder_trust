import "dotenv/config";
import {
  Keypair,
  PublicKey,
  LAMPORTS_PER_SOL,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { getBuySolAmountFromTokenAmount } = require("@pump-fun/pump-sdk");
import BN from "bn.js";
import { connection } from "../config.js";
import { loadWalletsJson } from "../utils/wallets.js";
import { fetchBondingCurveStateForBuy } from "../utils/pumpSwap.js";
import { BUY_SOL_COST_MULTIPLIER } from "../constants.js";

const RENT_ATA_LAMPORTS = 2_040_000;
const RENT_BONDING_CURVE_USER = 2_040_000;
const FEE_BUFFER = 150_000;

/**
 * Distribute SOL from the seller wallet to buyer wallets so they have enough for:
 * - Creating Token-2022 ATA (~2.04M lamports)
 * - Creating bonding curve user account (~2.04M lamports)
 * - Buy amount (from BUY_PERCENT or SOL_PER_BUYER)
 * - Fee buffer (~150k lamports)
 *
 * Use BUY_PERCENT (e.g. 0.75 for 0.75% of supply) to compute SOL from bonding curve.
 * Otherwise uses SOL_PER_BUYER (default 0.006 SOL).
 *
 * Usage: npm run distribute-sol
 */
async function main() {
  const wallets = loadWalletsJson();
  const seller = Keypair.fromSecretKey(bs58.decode(wallets.sellerPrivateKey));
  const buyers = wallets.buyerPrivateKeys.map((pk) =>
    Keypair.fromSecretKey(bs58.decode(pk))
  );

  let targetLamports: number;

  const buyPercentEnv = process.env.BUY_PERCENT;
  if (buyPercentEnv) {
    const buyPercent = parseFloat(buyPercentEnv);
    if (isNaN(buyPercent) || buyPercent <= 0 || buyPercent > 100) {
      console.error("BUY_PERCENT must be 0-100 (e.g. 0.75 for 0.75%)");
      process.exit(1);
    }
    const mintStr = process.env.MINT_ADDRESS;
    if (!mintStr) {
      console.error("MINT_ADDRESS is required when using BUY_PERCENT");
      process.exit(1);
    }
    const mint = new PublicKey(mintStr);
    const state = await fetchBondingCurveStateForBuy(mint, buyers[0]!.publicKey);
    if (state.bondingCurve.complete) {
      console.error("Token has graduated to Raydium. Cannot buy on Pump.fun.");
      process.exit(1);
    }
    const supply = state.bondingCurve.tokenTotalSupply;
    const tokenAmount = supply.mul(new BN(Math.round(buyPercent * 1e4))).div(new BN(1e6));
    const solBn = getBuySolAmountFromTokenAmount({
      global: state.global,
      feeConfig: null,
      mintSupply: supply,
      bondingCurve: state.bondingCurve,
      amount: tokenAmount,
    });
    const buySolLamports = Math.ceil(Number(solBn.toString()) * BUY_SOL_COST_MULTIPLIER);
    const extraBuffer = parseInt(process.env.EXTRA_SOL_BUFFER ?? "0", 10) || 0;
    targetLamports =
      buySolLamports +
      RENT_ATA_LAMPORTS +
      RENT_BONDING_CURVE_USER +
      FEE_BUFFER +
      extraBuffer;
    console.log(
      `BUY_PERCENT=${buyPercent}% → ~${(targetLamports / LAMPORTS_PER_SOL).toFixed(6)} SOL per buyer (incl. rent + buffer)`
    );
  } else {
    const solPerBuyerEnv = process.env.SOL_PER_BUYER;
    const solPerBuyer = solPerBuyerEnv ? parseFloat(solPerBuyerEnv) : 0.006;
    if (isNaN(solPerBuyer) || solPerBuyer <= 0) {
      console.error("SOL_PER_BUYER must be a positive number (SOL per buyer)");
      process.exit(1);
    }
    targetLamports = Math.floor(solPerBuyer * LAMPORTS_PER_SOL);
  }
  const sellerBalance = await connection.getBalance(seller.publicKey);

  console.log(`Seller: ${seller.publicKey.toBase58()}`);
  console.log(`  Balance: ${(sellerBalance / LAMPORTS_PER_SOL).toFixed(6)} SOL`);
  console.log(`  Target per buyer: ${(targetLamports / LAMPORTS_PER_SOL).toFixed(6)} SOL\n`);

  const transfers: { recipient: typeof buyers[0]; lamports: number }[] = [];

  for (let i = 0; i < buyers.length; i++) {
    const buyer = buyers[i];
    const balance = await connection.getBalance(buyer.publicKey);
    const needed = Math.max(0, targetLamports - balance);
    if (needed > 0) {
      transfers.push({ recipient: buyer, lamports: needed });
      console.log(
        `  Buyer ${i + 1}: ${buyer.publicKey.toBase58()} has ${(balance / LAMPORTS_PER_SOL).toFixed(6)} SOL → need ${(needed / LAMPORTS_PER_SOL).toFixed(6)} more`
      );
    } else {
      console.log(
        `  Buyer ${i + 1}: ${buyer.publicKey.toBase58()} has ${(balance / LAMPORTS_PER_SOL).toFixed(6)} SOL ✓ (enough)`
      );
    }
  }

  if (transfers.length === 0) {
    console.log("\nAll buyers have sufficient SOL. Nothing to do.");
    return;
  }

  const totalNeeded = transfers.reduce((s, t) => s + t.lamports, 0);
  const estFee = 20_000;
  if (sellerBalance < totalNeeded + estFee) {
    console.error(
      `\nSeller has insufficient SOL: ${(sellerBalance / LAMPORTS_PER_SOL).toFixed(6)} SOL (need ~${((totalNeeded + estFee) / LAMPORTS_PER_SOL).toFixed(6)} to distribute)`
    );
    process.exit(1);
  }

  const instructions = transfers.map(({ recipient, lamports }) =>
    SystemProgram.transfer({
      fromPubkey: seller.publicKey,
      toPubkey: recipient.publicKey,
      lamports,
    })
  );

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    instructions,
    payerKey: seller.publicKey,
    recentBlockhash: blockhash,
  }).compileToV0Message();

  const vTx = new VersionedTransaction(msg);
  vTx.sign([seller]);

  console.log(
    `\nSending ${(totalNeeded / LAMPORTS_PER_SOL).toFixed(6)} SOL to ${transfers.length} buyer(s)...`
  );

  const sig = await connection.sendRawTransaction(vTx.serialize(), {
    skipPreflight: false,
    preflightCommitment: "confirmed",
  });

  console.log(`Transaction sent: ${sig}`);

  const conf = await connection.confirmTransaction(sig, "confirmed");
  if (conf.value.err) {
    console.error("Transaction failed:", conf.value.err);
    process.exit(1);
  }
  console.log("Distribution confirmed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
