import "dotenv/config";
import {
  Keypair,
  PublicKey,
  LAMPORTS_PER_SOL,
  ComputeBudgetProgram,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";

import { connection } from "../config.js";
import { PRIORITY_FEE, COMPUTE_UNITS } from "../constants.js";
import { loadWalletsJson } from "../utils/wallets.js";

const DESTINATION_ADDRESS = "EFQdBR9fFVnfS5wa57m6h6TSTHSRHuF2B9kdFAX5tZhA";
const SEND_TX_COMPUTE_UNITS = 50_000;
const BASE_FEE_LAMPORTS = 5_000; // per signature

/** Estimated fee for the send tx: base + (compute units × priority price). */
function getEstimatedFeeLamports(): number {
  const microLamports = Math.floor(
    ((PRIORITY_FEE * LAMPORTS_PER_SOL - BASE_FEE_LAMPORTS) * 1e6) / COMPUTE_UNITS
  );
  const priorityLamports = Math.ceil(
    (SEND_TX_COMPUTE_UNITS * microLamports) / 1e6
  );
  return BASE_FEE_LAMPORTS + priorityLamports;
}

/**
 * Send (almost) all SOL from the main wallet (seller) to a destination address.
 * Leaves enough for the transaction fee.
 *
 * Usage: npm run send-main-to-address
 */
async function main() {
  const wallets = loadWalletsJson();
  const mainWallet = Keypair.fromSecretKey(
    bs58.decode(wallets.sellerPrivateKey)
  );
  const destination = new PublicKey(
    process.env.SEND_MAIN_TO_ADDRESS ?? DESTINATION_ADDRESS
  );

  const feeReserve = getEstimatedFeeLamports();
  const balance = await connection.getBalance(mainWallet.publicKey);
  const toSend = balance > feeReserve ? balance - feeReserve : 0;

  if (toSend <= 0) {
    console.log(
      `Main wallet ${mainWallet.publicKey.toBase58()} has ${(balance / LAMPORTS_PER_SOL).toFixed(6)} SOL (need > ${(feeReserve / LAMPORTS_PER_SOL).toFixed(6)} for fee).`
    );
    process.exit(1);
  }

  const microLamports = Math.floor(
    ((PRIORITY_FEE * LAMPORTS_PER_SOL - BASE_FEE_LAMPORTS) * 1e6) / COMPUTE_UNITS
  );

  console.log(
    `Estimated fee: ${feeReserve} lamports (${(feeReserve / LAMPORTS_PER_SOL).toFixed(6)} SOL)`
  );

  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: SEND_TX_COMPUTE_UNITS }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    SystemProgram.transfer({
      fromPubkey: mainWallet.publicKey,
      toPubkey: destination,
      lamports: toSend,
    }),
  ];

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    instructions: ixs,
    payerKey: mainWallet.publicKey,
    recentBlockhash: blockhash,
  }).compileToV0Message();
  const vTx = new VersionedTransaction(msg);
  vTx.sign([mainWallet]);

  console.log(
    `Sending ${(toSend / LAMPORTS_PER_SOL).toFixed(6)} SOL from ${mainWallet.publicKey.toBase58()} to ${destination.toBase58()}...`
  );

  const sig = await connection.sendRawTransaction(vTx.serialize(), {
    skipPreflight: false,
    preflightCommitment: "confirmed",
  });
  await connection.confirmTransaction(sig, "confirmed");

  console.log(`Done. Signature: ${sig}`);
  console.log(`https://solscan.io/tx/${sig}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
