import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WALLETS_JSON_PATH = join(__dirname, "..", "wallets.json");

export interface WalletsJson {
  sellerPrivateKey: string;
  buyerPrivateKeys: string[];
}

export function loadWalletsJson(): WalletsJson {
  if (!existsSync(WALLETS_JSON_PATH)) {
    throw new Error(`wallets.json not found. Run "npm run create-wallets" first.`);
  }
  const raw = readFileSync(WALLETS_JSON_PATH, "utf-8");
  return JSON.parse(raw) as WalletsJson;
}
