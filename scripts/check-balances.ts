import "dotenv/config";
import { connection } from "../config.js";
import { sellerKeypair, buyerKeypairs } from "../settings.js";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";

async function main() {
  const seller = sellerKeypair;
  console.log("Seller:", seller.publicKey.toBase58());
  const sellerBal = await connection.getBalance(seller.publicKey);
  console.log("  Balance:", sellerBal / LAMPORTS_PER_SOL, "SOL (", sellerBal, "lamports )");
  
  for (let i = 0; i < buyerKeypairs.length; i++) {
    const buyer = buyerKeypairs[i]!;
    console.log(`Buyer ${i+1}:`, buyer.publicKey.toBase58());
    const bal = await connection.getBalance(buyer.publicKey);
    console.log("  Balance:", bal / LAMPORTS_PER_SOL, "SOL (", bal, "lamports )");
  }
}
main();
