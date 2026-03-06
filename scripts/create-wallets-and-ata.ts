import "dotenv/config";
import { writeFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import {
  Keypair,
  PublicKey,
  TransactionInstruction,
  ComputeBudgetProgram,
  VersionedTransaction,
  TransactionMessage,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import bs58 from "bs58";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WALLETS_JSON_PATH = join(__dirname, "..", "wallets.json");

import type { WalletsJson } from "../utils/wallets.js";
import { loadWalletsJson } from "../utils/wallets.js";
export type { WalletsJson };
export { loadWalletsJson };

const LAMPORTS_PER_SOL = 1e9;

/**
 * Script modes:
 *   create-wallets  - Generate 5 keypairs (1 seller + 4 buyers), save to wallets.json
 *   create-ata      - Create Token-2022 ATAs for MINT_ADDRESS for seller + buyers from wallets.json
 *
 * Usage:
 *   npm run create-wallets
 *   npm run create-ata
 */
async function main() {
  const mode = process.argv[2] ?? "create-wallets";

  if (mode === "create-wallets") {
    await createWallets();
  } else if (mode === "create-ata") {
    await createAta();
  } else {
    console.error("Usage: npm run create-wallets | npm run create-ata");
    process.exit(1);
  }
}

async function createWallets() {
  console.log("Generating 5 wallets (1 seller + 4 buyers)...\n");

  const seller = Keypair.generate();
  const buyers = [1, 2, 3, 4].map(() => Keypair.generate());

  const data: WalletsJson = {
    sellerPrivateKey: bs58.encode(seller.secretKey),
    buyerPrivateKeys: buyers.map((b) => bs58.encode(b.secretKey)),
  };

  writeFileSync(WALLETS_JSON_PATH, JSON.stringify(data, null, 2));
  console.log(`Saved to ${WALLETS_JSON_PATH}\n`);
  console.log("Public addresses:");
  console.log(`  Seller: ${seller.publicKey.toBase58()}`);
  buyers.forEach((b, i) => console.log(`  Buyer ${i + 1}: ${b.publicKey.toBase58()}`));
  console.log();
  console.log("Fund the seller and buyer wallets with SOL, then run 'npm run create-ata' to create ATAs.");
}

async function createAta() {
  const mintStr = process.env.MINT_ADDRESS;
  if (!mintStr) {
    console.error("MINT_ADDRESS must be set in .env");
    process.exit(1);
  }

  const wallets = loadWalletsJson();
  const { connection } = await import("../config.js");
  const mint = new PublicKey(mintStr);
  const seller = Keypair.fromSecretKey(bs58.decode(wallets.sellerPrivateKey));
  const buyers = wallets.buyerPrivateKeys.map((pk) => Keypair.fromSecretKey(bs58.decode(pk)));

  const allWallets = [seller, ...buyers];
  const instructions: TransactionInstruction[] = [];

  // Pump uses allowOwnerOffCurve=true for token accounts (bonding curve format)
  for (const wallet of allWallets) {
    const ata = getAssociatedTokenAddressSync(
      mint,
      wallet.publicKey,
      true,
      TOKEN_2022_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    instructions.push(
      createAssociatedTokenAccountIdempotentInstruction(
        wallet.publicKey,
        ata,
        wallet.publicKey,
        mint,
        TOKEN_2022_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
      )
    );
  }

  const microLamports = 50_000;
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
    ...instructions,
  ];

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    instructions: ixs,
    payerKey: seller.publicKey,
    recentBlockhash: blockhash,
  }).compileToV0Message();

  const vTx = new VersionedTransaction(msg);
  vTx.sign([seller]);

  const balance = await connection.getBalance(seller.publicKey);
  const estFee = 10_000;
  if (balance < estFee) {
    console.error(
      `Seller ${seller.publicKey.toBase58()} has insufficient SOL: ${balance / LAMPORTS_PER_SOL} SOL (need ~${estFee / LAMPORTS_PER_SOL} for tx fee)`
    );
    process.exit(1);
  }

  console.log(`Creating Token-2022 ATAs for mint ${mintStr}`);
  console.log(`  Seller: ${seller.publicKey.toBase58()}`);
  buyers.forEach((b, i) => console.log(`  Buyer ${i + 1}: ${b.publicKey.toBase58()}`));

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
  console.log("ATAs created successfully.");
}

const isEntryPoint = process.argv[1]?.includes("create-wallets-and-ata");
if (isEntryPoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
