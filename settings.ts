import { existsSync, readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WALLETS_JSON_PATH = join(__dirname, "wallets.json");

function retrieveEnv(name: string): string {
  const v = process.env[name] ?? "";
  if (!v) {
    console.error(`${name} is not set`);
    process.exit(1);
  }
  return v;
}

export const MINT_ADDRESS = retrieveEnv("MINT_ADDRESS");

function loadKeypairs(): { seller: Keypair; buyers: Keypair[] } {
  if (existsSync(WALLETS_JSON_PATH)) {
    const raw = readFileSync(WALLETS_JSON_PATH, "utf-8");
    const data = JSON.parse(raw) as { sellerPrivateKey: string; buyerPrivateKeys: string[] };
    const seller = Keypair.fromSecretKey(bs58.decode(data.sellerPrivateKey));
    const buyers = data.buyerPrivateKeys.map((pk: string) =>
      Keypair.fromSecretKey(bs58.decode(pk))
    );
    return { seller, buyers };
  }

  const sellerKeyStr = retrieveEnv("SELLER_PRIVATE_KEY");
  const buyerKeysStr = retrieveEnv("BUYER_PRIVATE_KEYS");
  const buyerKeys = buyerKeysStr.split(",").map((s) => s.trim()).filter(Boolean);
  return {
    seller: Keypair.fromSecretKey(bs58.decode(sellerKeyStr)),
    buyers: buyerKeys.map((pk) => Keypair.fromSecretKey(bs58.decode(pk))),
  };
}

const { seller: sellerKeypair, buyers: allBuyerKeypairs } = loadKeypairs();

/** Number of buyer wallets to use (from .env; default 4). Must have at least this many keys. */
const NUM_BUYERS_ENV = Math.max(
  1,
  Math.min(50, parseInt(process.env.NUM_BUYERS ?? "4", 10) || 4)
);

if (allBuyerKeypairs.length < NUM_BUYERS_ENV) {
  console.error(
    `Not enough buyer wallets: NUM_BUYERS=${NUM_BUYERS_ENV} but only ${allBuyerKeypairs.length} provided (wallets.json or BUYER_PRIVATE_KEYS)`
  );
  process.exit(1);
}

export const NUM_BUYERS = NUM_BUYERS_ENV;
/** First NUM_BUYERS keypairs from the loaded list. */
export const buyerKeypairs = allBuyerKeypairs.slice(0, NUM_BUYERS);
export { sellerKeypair };

/** Optional comma-separated ratios (e.g. 0.25,0.25,0.25,0.25). Must match NUM_BUYERS when set. */
const RATIOS_STR = process.env.BUYER_RATIOS ?? "";
export const BUYER_RATIOS: number[] | null = RATIOS_STR
  ? RATIOS_STR.split(",")
      .map((s) => parseFloat(s.trim()))
      .filter((n) => !isNaN(n) && n > 0)
  : null;

if (BUYER_RATIOS && BUYER_RATIOS.length !== NUM_BUYERS) {
  console.error(
    `BUYER_RATIOS must have ${NUM_BUYERS} values (one per buyer), got ${BUYER_RATIOS.length}`
  );
  process.exit(1);
}

/** Extra % of token supply each buyer buys from the curve (not from seller). E.g. 0.5 = each buys +0.5% of supply from market. */
export const EXTRA_PERCENT = Math.max(
  0,
  Math.min(100, parseFloat(process.env.EXTRA_PERCENT ?? "0") || 0)
);

/** Extra SOL buffer in lamports per buy (added to estimated SOL for slippage). */
export const EXTRA_SOL_BUFFER = Math.max(
  0,
  parseInt(process.env.EXTRA_SOL_BUFFER ?? "0", 10) || 0
);
