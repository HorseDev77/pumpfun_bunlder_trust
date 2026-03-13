import "dotenv/config";
import { Connection, PublicKey } from "@solana/web3.js";

const RPC = process.env.RPC_ENDPOINT!;
const conn = new Connection(RPC, "confirmed");
const FLASH = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");

async function main() {
  console.log("Fetching recent FLASH signatures...");
  const sigs = await conn.getSignaturesForAddress(FLASH, { limit: 30 });
  
  let found = 0;
  for (const sig of sigs) {
    if (sig.err) continue;
    
    const tx = await conn.getTransaction(sig.signature, {
      maxSupportedTransactionVersion: 0,
      commitment: "confirmed",
    });
    if (!tx) continue;
    
    const msg = tx.transaction.message;
    const keys = msg.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses ?? undefined });
    
    for (let i = 0; i < msg.compiledInstructions.length; i++) {
      const ix = msg.compiledInstructions[i];
      const programId = keys.get(ix.programIdIndex)!;
      
      if (!programId.equals(FLASH)) continue;
      if (ix.data[0] !== 0) continue; // only buy instructions
      if (ix.accountKeyIndexes.length < 28) continue; // only full buy (not 5-account ones)
      
      found++;
      console.log(`\n=== FLASH buy #${found}: ${sig.signature.slice(0, 20)}... ===`);
      console.log(`  Accounts: ${ix.accountKeyIndexes.length}, Data: ${ix.data.length} bytes`);
      console.log(`  Data bytes [17-21]: ATA=${ix.data[17]} hops=${ix.data[18]} remaining=${ix.data[19]} route1=${ix.data[20]} route2=${ix.data[21]}`);
      
      // Check ALL account owners
      for (let j = 0; j < ix.accountKeyIndexes.length; j++) {
        const key = keys.get(ix.accountKeyIndexes[j])!;
        let label = "";
        try {
          const info = await conn.getAccountInfo(key);
          if (info) label = `owner=${info.owner.toBase58().slice(0,12)}... data=${info.data.length}b`;
          else label = "(not found)";
        } catch { label = "(error)"; }
        console.log(`    [${j}] ${key.toBase58()} ${label}`);
      }
      
      if (found >= 2) return;
      break;
    }
  }
}

main().catch(console.error);
