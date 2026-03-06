import "dotenv/config";
import {
  Connection,
  PublicKey,
  Keypair,
  LAMPORTS_PER_SOL,
  ComputeBudgetProgram,
  VersionedTransaction,
  TransactionMessage,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
} from "@solana/spl-token";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { OnlinePumpSdk, PumpSdk, getBuyTokenAmountFromSolAmount } = require("@pump-fun/pump-sdk");
import BN from "bn.js";
import bs58 from "bs58";
import { loadWalletsJson } from "../utils/wallets.js";

const RPC = process.env.RPC_ENDPOINT || "";
const WS = process.env.RPC_WEBSOCKET_ENDPOINT || "";
if (!RPC) {
  console.error("RPC_ENDPOINT must be set in .env");
  process.exit(1);
}
const connection = new Connection(RPC, { wsEndpoint: WS || undefined, commitment: "confirmed" });

const SLIPPAGE = Number(process.env.SLIPPAGE ?? "15");
const PRIORITY_FEE = Number(process.env.PRIORITY_FEE ?? "0.0001");

/**
 * Buy target token for the seller wallet.
 * Uses MINT_ADDRESS and BUY_SOL_AMOUNT from .env.
 *
 * Usage: npm run buy-token-seller
 */
async function main() {
  const mintStr = process.env.MINT_ADDRESS;
  const buySolStr = process.env.BUY_SOL_AMOUNT;

  if (!mintStr || !buySolStr) {
    console.error("MINT_ADDRESS and BUY_SOL_AMOUNT must be set in .env");
    process.exit(1);
  }

  const buySolAmount = parseFloat(buySolStr);
  if (isNaN(buySolAmount) || buySolAmount <= 0) {
    console.error("BUY_SOL_AMOUNT must be a positive number (SOL to spend)");
    process.exit(1);
  }

  const wallets = loadWalletsJson();
  const seller = Keypair.fromSecretKey(bs58.decode(wallets.sellerPrivateKey));
  const mint = new PublicKey(mintStr);

  const solBalance = await connection.getBalance(seller.publicKey);
  let tokenBalance = 0n;
  try {
    // Pump uses allowOwnerOffCurve=true for token accounts
    const ata = getAssociatedTokenAddressSync(
      mint,
      seller.publicKey,
      true,
      TOKEN_2022_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );
    const account = await getAccount(connection, ata, "confirmed", TOKEN_2022_PROGRAM_ID);
    tokenBalance = account.amount;
  } catch {
    /* no token account yet */
  }

  console.log(`Seller: ${seller.publicKey.toBase58()}`);
  console.log(`  SOL:   ${(solBalance / LAMPORTS_PER_SOL).toFixed(6)} SOL`);
  console.log(`  Token: ${tokenBalance.toString()} (for mint ${mintStr})\n`);

  const onlineSdk = new OnlinePumpSdk(connection);
  const sdk = new PumpSdk();

  const global = await onlineSdk.fetchGlobal();
  const { bondingCurveAccountInfo, bondingCurve, associatedUserAccountInfo } =
    await onlineSdk.fetchBuyState(mint, seller.publicKey, TOKEN_2022_PROGRAM_ID);

  if (bondingCurve.complete) {
    console.error(
      "BondingCurveComplete: The token has graduated to Raydium. Cannot buy on Pump.fun."
    );
    process.exit(1);
  }

  const solAmountBn = new BN(Math.floor(buySolAmount * LAMPORTS_PER_SOL));
  const amountTokens = getBuyTokenAmountFromSolAmount({
    global,
    feeConfig: null,
    mintSupply: bondingCurve.tokenTotalSupply,
    bondingCurve,
    amount: solAmountBn,
  });

  const instructions: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 100_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: Math.floor(
        ((PRIORITY_FEE * LAMPORTS_PER_SOL - 5000) * 1e6) / 250_000
      ),
    }),
  ];

  // SDK creates (mint, user, true) ATA when needed - Pump uses allowOwnerOffCurve=true
  const buyIxs = await sdk.buyInstructions({
    global,
    bondingCurveAccountInfo,
    bondingCurve,
    associatedUserAccountInfo: associatedUserAccountInfo ?? null,
    mint,
    user: seller.publicKey,
    amount: amountTokens,
    solAmount: solAmountBn,
    slippage: SLIPPAGE,
    tokenProgram: TOKEN_2022_PROGRAM_ID,
  });

  instructions.push(...buyIxs);

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    instructions,
    payerKey: seller.publicKey,
    recentBlockhash: blockhash,
  }).compileToV0Message();

  const vTx = new VersionedTransaction(msg);
  vTx.sign([seller]);

  const balance = await connection.getBalance(seller.publicKey);
  // Rent for up to 2 new accounts (seller ATA + bonding curve user acct) + tx/priority fees
  const RENT_ATA_LAMPORTS = 4_200_000;
  const FEE_BUFFER = 150_000;
  const minRequired = solAmountBn.toNumber() + RENT_ATA_LAMPORTS + FEE_BUFFER;
  if (balance < minRequired) {
    console.error(
      `Seller has insufficient SOL: ${(balance / LAMPORTS_PER_SOL).toFixed(6)} SOL (need ~${(minRequired / LAMPORTS_PER_SOL).toFixed(6)} = buy amount + ATA rent + fees)`
    );
    process.exit(1);
  }

  console.log(
    `Buying ~${amountTokens.toString()} tokens for ${buySolAmount} SOL (slippage: ${SLIPPAGE}%)`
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
  console.log("Buy confirmed.");

  const newSolBalance = await connection.getBalance(seller.publicKey);
  let newTokenBalance = 0n;
  try {
    const ata = getAssociatedTokenAddressSync(
      mint,
      seller.publicKey,
      true,
      TOKEN_2022_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );
    const account = await getAccount(connection, ata, "confirmed", TOKEN_2022_PROGRAM_ID);
    newTokenBalance = account.amount;
  } catch {
    /* no token account */
  }
  console.log(`\nNew balance:`);
  console.log(`  SOL:   ${(newSolBalance / LAMPORTS_PER_SOL).toFixed(6)} SOL`);
  console.log(`  Token: ${newTokenBalance.toString()}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
