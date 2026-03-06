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
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
} from "@solana/spl-token";
import { createRequire } from "module";
import bs58 from "bs58";

const require = createRequire(import.meta.url);
const { PUMP_SDK, userVolumeAccumulatorPda } = require("@pump-fun/pump-sdk");

import { connection } from "../config.js";
import { SLIPPAGE, COMPUTE_UNITS, PRIORITY_FEE } from "../constants.js";
import { loadWalletsJson } from "../utils/wallets.js";
import {
  fetchBondingCurveState,
  getSellInstructions,
  getCloseSellerAtaInstruction,
} from "../utils/pumpSwap.js";


/**
 * Sell all tokens in each wallet, close all ATAs and user volume accumulator,
 * then transfer all SOL from non-main wallets to the main (seller) wallet.
 *
 * Main wallet = seller from wallets.json.
 * Processes: seller + all buyers.
 *
 * Usage: npm run sell-all-and-gather
 */
async function main() {
  const wallets = loadWalletsJson();
  const mainWallet = Keypair.fromSecretKey(
    bs58.decode(wallets.sellerPrivateKey)
  );
  const buyerKeypairs = wallets.buyerPrivateKeys.map((pk) =>
    Keypair.fromSecretKey(bs58.decode(pk))
  );
  const allWallets = [mainWallet, ...buyerKeypairs];

  // Optional: extra wallets to drain-only (e.g. old addresses with ~0.002 SOL remaining)
  const remainDrainKeys = (process.env.REMAIN_DRAIN_KEYS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const extraDrainKeypairs = remainDrainKeys.map((pk) =>
    Keypair.fromSecretKey(bs58.decode(pk))
  );

  const microLamports = Math.floor(
    ((PRIORITY_FEE * LAMPORTS_PER_SOL - 5000) * 1e6) / COMPUTE_UNITS
  );

  console.log("Main wallet (destination for SOL):", mainWallet.publicKey.toBase58());
  console.log(
    "Wallets to process:",
    allWallets.map((w) => w.publicKey.toBase58()).join(", ")
  );
  if (extraDrainKeypairs.length > 0) {
    console.log(
      "Extra drain-only (REMAIN_DRAIN_KEYS):",
      extraDrainKeypairs.map((w) => w.publicKey.toBase58()).join(", ")
    );
  }
  console.log("");

  for (const wallet of allWallets) {
    await processWallet(
      wallet,
      wallet.publicKey.equals(mainWallet.publicKey),
      mainWallet,
      microLamports
    );
  }

  for (const wallet of extraDrainKeypairs) {
    console.log(`\n--- Drain-only ${wallet.publicKey.toBase58()} ---`);
    await drainWalletToMain(
      wallet.publicKey,
      wallet,
      mainWallet.publicKey,
      mainWallet,
      microLamports
    );
  }

  console.log("\nDone. Check main wallet balance:");
  const mainBalance = await connection.getBalance(mainWallet.publicKey);
  console.log(
    `  ${mainWallet.publicKey.toBase58()}: ${(mainBalance / LAMPORTS_PER_SOL).toFixed(6)} SOL`
  );
}

async function processWallet(
  wallet: Keypair,
  isMainWallet: boolean,
  mainWalletKeypair: Keypair,
  microLamports: number
) {
  const owner = wallet.publicKey;
  const mainWalletPubkey = mainWalletKeypair.publicKey;
  console.log(`\n--- Wallet ${owner.toBase58()} ---`);

  const parsed = await connection.getParsedTokenAccountsByOwner(owner, {
    programId: TOKEN_2022_PROGRAM_ID,
  });

  const withBalance = (parsed.value || []).filter(({ account }) => {
    const amt = account.data.parsed?.info?.tokenAmount?.amount;
    return amt && BigInt(amt) > 0n;
  });

  if (withBalance.length === 0) {
    console.log("  No token balances (Token-2022); will only gather SOL.");
  } else {
    console.log(`  Found ${withBalance.length} token account(s) with balance.`);
  }

  for (const { pubkey, account } of withBalance) {
    const mintStr = account.data.parsed?.info?.mint;
    const amountStr = account.data.parsed?.info?.tokenAmount?.amount;
    if (!mintStr || !amountStr) continue;

    const mint = new PublicKey(mintStr);
    const amount = BigInt(amountStr);
    if (amount <= 0n) continue;

    try {
      const state = await fetchBondingCurveState(mint, owner);
      if (state.bondingCurve.complete) {
        console.log(
          `  Skip mint ${mint.toBase58()}: bonding curve complete (graduated); will still gather SOL.`
        );
        continue;
      }

      const sellIxs = await getSellInstructions(
        wallet,
        mint,
        amount,
        SLIPPAGE,
        state
      );
      const closeIx = getCloseSellerAtaInstruction(owner, mint);

      const ixs = [
        ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
        ...sellIxs,
        closeIx,
      ];

      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const msg = new TransactionMessage({
        instructions: ixs,
        payerKey: owner,
        recentBlockhash: blockhash,
      }).compileToV0Message();
      const vTx = new VersionedTransaction(msg);
      vTx.sign([wallet]);

      const sig = await connection.sendRawTransaction(vTx.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
      console.log(
        `  Sold and closed ATA for mint ${mint.toBase58().slice(0, 8)}...: ${sig}`
      );
      await connection.confirmTransaction(sig, "confirmed");
    } catch (err) {
      // Token not on pump / curve missing / etc.: skip sell+close, still gather SOL below
      console.warn(
        `  Skip mint ${mint.toBase58()}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  try {
    const uvaPda = userVolumeAccumulatorPda(owner);
    const uvaInfo = await connection.getAccountInfo(uvaPda);
    if (uvaInfo) {
      const closeIx = await PUMP_SDK.closeUserVolumeAccumulator(owner);
      const ixs = [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 100_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
        closeIx,
      ];
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const msg = new TransactionMessage({
        instructions: ixs,
        payerKey: owner,
        recentBlockhash: blockhash,
      }).compileToV0Message();
      const vTx = new VersionedTransaction(msg);
      vTx.sign([wallet]);
      const sig = await connection.sendRawTransaction(vTx.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
      console.log(`  Closed user volume accumulator: ${sig}`);
      await connection.confirmTransaction(sig, "confirmed");
    }
  } catch (err) {
    console.error(
      "  Error closing user volume accumulator:",
      err instanceof Error ? err.message : err
    );
  }

  if (!isMainWallet) {
    await drainWalletToMain(owner, wallet, mainWalletPubkey, mainWalletKeypair, microLamports);
  }
}

async function drainWalletToMain(
  owner: PublicKey,
  wallet: Keypair,
  mainWalletPubkey: PublicKey,
  mainWalletKeypair: Keypair,
  microLamports: number
) {
  const sendTransfer = async (lamports: number): Promise<void> => {
    if (lamports <= 0) return;
    const ixs = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 50_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
      SystemProgram.transfer({
        fromPubkey: owner,
        toPubkey: mainWalletPubkey,
        lamports,
      }),
    ];
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const msg = new TransactionMessage({
      instructions: ixs,
      payerKey: mainWalletPubkey,
      recentBlockhash: blockhash,
    }).compileToV0Message();
    const vTx = new VersionedTransaction(msg);
    vTx.sign([mainWalletKeypair, wallet]);
    const sig = await connection.sendRawTransaction(vTx.serialize(), {
      skipPreflight: false,
      preflightCommitment: "confirmed",
    });
    console.log(
      `  Transferred ${(lamports / LAMPORTS_PER_SOL).toFixed(6)} SOL to main (drained to 0): ${sig}`
    );
    await connection.confirmTransaction(sig, "confirmed");
  };

  const isDebitError = (e: unknown) => {
    const s = String(e);
    return s.includes("debit") || s.includes("insufficient funds") || s.includes("prior credit");
  };

  let balance = await connection.getBalance(owner, "confirmed");
  if (balance <= 0) {
    console.log("  No SOL to transfer.");
    return;
  }

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const toSend = await connection.getBalance(owner, "confirmed");
      if (toSend <= 0) {
        console.log("  No SOL to transfer (balance 0).");
        return;
      }
      await sendTransfer(toSend);
      return;
    } catch (err) {
      if (!isDebitError(err)) throw err;
      if (attempt < maxAttempts) {
        console.warn(
          `  Transfer failed (attempt ${attempt}/${maxAttempts}); waiting 2s and retrying with fresh balance...`
        );
        await new Promise((r) => setTimeout(r, 2000));
      } else {
        console.warn(
          "  Wallet has no SOL to transfer (balance may be 0 or stale); skipping."
        );
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
