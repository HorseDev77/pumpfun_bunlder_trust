/**
 * Fetch a FLASH Pump bonding-curve buy tx and show inner (CPI) instructions.
 * This will reveal what Pump accounts FLASH actually uses internally.
 */
import "dotenv/config";
import { connection } from "../config.js";
import { PublicKey, AddressLookupTableAccount } from "@solana/web3.js";

const FLASH_PROGRAM_ID = "FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9";
const PUMP_PROGRAM_ID = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";

async function main() {
  const programId = new PublicKey(FLASH_PROGRAM_ID);
  const sigs = await connection.getSignaturesForAddress(programId, { limit: 50 });

  for (const { signature } of sigs) {
    const tx = await connection.getTransaction(signature, {
      maxSupportedTransactionVersion: 0,
    });
    if (!tx?.transaction) continue;

    const msg = tx.transaction.message;
    const hasALTs = "addressTableLookups" in msg && (msg as any).addressTableLookups?.length > 0;

    let accountKeys;
    try {
      if (hasALTs) {
        const altAddresses = (msg as any).addressTableLookups.map((l: any) => l.accountKey);
        const altResults: (AddressLookupTableAccount | null)[] = [];
        for (const addr of altAddresses) {
          try {
            const res = await connection.getAddressLookupTable(addr);
            altResults.push(res.value);
          } catch { altResults.push(null); }
        }
        const alts = altResults.filter((a): a is AddressLookupTableAccount => a != null);
        accountKeys = msg.getAccountKeys({ addressLookupTableAccounts: alts });
      } else {
        accountKeys = msg.getAccountKeys();
      }
    } catch { continue; }

    const keyStrings: string[] = [];
    for (let i = 0; i < accountKeys.length; i++) {
      keyStrings.push(accountKeys.get(i)!.toBase58());
    }

    // Find FLASH buy instruction with Pump program in accounts (bonding curve route)
    const instructions = msg.compiledInstructions;
    for (let i = 0; i < instructions.length; i++) {
      const ix = instructions[i];
      const progIdx = ix.programIdIndex;
      if (progIdx >= keyStrings.length) continue;
      if (keyStrings[progIdx] !== FLASH_PROGRAM_ID) continue;
      if (ix.accountKeyIndexes.length < 20) continue;

      // Check if Pump program is in the accounts
      const ixAccounts = ix.accountKeyIndexes.map((idx: number) => keyStrings[idx]);
      if (!ixAccounts.includes(PUMP_PROGRAM_ID)) continue;

      const ok = !tx.meta?.err;
      if (!ok) continue;

      console.log("=== FLASH Pump bonding curve buy ===");
      console.log("Tx:", signature);
      console.log("Outer instruction index:", i);
      console.log("Account count:", ix.accountKeyIndexes.length);
      console.log("Outer accounts:");
      ix.accountKeyIndexes.forEach((idx: number, pos: number) => {
        console.log(`  ${pos}: ${keyStrings[idx]}`);
      });
      console.log("Data (hex):", Buffer.from(ix.data).toString("hex"));

      // Show inner instructions for this outer instruction index
      if (tx.meta?.innerInstructions) {
        for (const inner of tx.meta.innerInstructions) {
          if (inner.index !== i) continue;
          console.log("\n--- Inner instructions (CPI calls from FLASH) ---");
          for (let j = 0; j < inner.instructions.length; j++) {
            const iix = inner.instructions[j];
            const prog = keyStrings[iix.programIdIndex] ?? "UNKNOWN";
            console.log(`\n  Inner ix ${j}: program=${prog}`);
            console.log(`  Account count: ${iix.accounts.length}`);
            iix.accounts.forEach((idx: number, pos: number) => {
              console.log(`    ${pos}: ${keyStrings[idx] ?? "UNKNOWN"}`);
            });
            if ((iix as any).data) {
              const d = Buffer.from((iix as any).data, "base58");
              console.log(`  Data (hex): ${d.toString("hex")}`);
            }
          }
        }
      }

      console.log("\n--- Logs ---");
      tx.meta?.logMessages?.forEach((l) => console.log("  " + l));

      return;
    }
  }
  console.log("No FLASH Pump bonding curve buy found.");
}

main().catch(console.error);
