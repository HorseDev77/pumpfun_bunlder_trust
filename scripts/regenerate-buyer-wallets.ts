import "dotenv/config";
import { writeFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

import type { WalletsJson } from "../utils/wallets.js";
import { loadWalletsJson } from "../utils/wallets.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WALLETS_JSON_PATH = join(__dirname, "..", "wallets.json");

const DEFAULT_NUM_BUYERS = 4;

/**
 * Regenerate only buyer wallets; keep the existing seller.
 * Writes updated wallets.json with the same seller and new buyer keypairs.
 *
 * Usage: npm run regenerate-buyer-wallets
 * Optional: NUM_BUYERS=6 npm run regenerate-buyer-wallets
 */
async function main() {
  const wallets = loadWalletsJson();
  const numBuyers = Math.max(
    1,
    Math.min(50, parseInt(process.env.NUM_BUYERS ?? String(DEFAULT_NUM_BUYERS), 10) || DEFAULT_NUM_BUYERS)
  );

  const buyers = Array.from({ length: numBuyers }, () => Keypair.generate());

  const data: WalletsJson = {
    sellerPrivateKey: wallets.sellerPrivateKey,
    buyerPrivateKeys: buyers.map((b) => bs58.encode(b.secretKey)),
  };

  writeFileSync(WALLETS_JSON_PATH, JSON.stringify(data, null, 2));
  console.log(`Updated ${WALLETS_JSON_PATH}`);
  console.log("Seller unchanged.");
  console.log(`Generated ${numBuyers} new buyer wallet(s):`);
  buyers.forEach((b, i) => console.log(`  Buyer ${i + 1}: ${b.publicKey.toBase58()}`));
  console.log("\nFund the new buyer wallets with SOL if needed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
