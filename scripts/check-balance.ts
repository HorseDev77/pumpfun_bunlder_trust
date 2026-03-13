import "dotenv/config";
import { connection } from "../config.js";
import { buyerKeypairs } from "../settings.js";

async function main() {
  for (let i = 0; i < buyerKeypairs.length; i++) {
    const bal = await connection.getBalance(buyerKeypairs[i].publicKey);
    console.log(`Buyer ${i}: ${buyerKeypairs[i].publicKey.toBase58().slice(0, 12)} = ${bal} lamports (${(bal / 1e9).toFixed(6)} SOL)`);
  }
}
main().catch(console.error);
