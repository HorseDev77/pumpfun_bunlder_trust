/**
 * Fetch a recent successful transaction that invokes the FLASH (Axiom) program
 * and print the exact account keys for the FLASH instruction.
 */
import "dotenv/config";
import { connection } from "../config.js";
import { AddressLookupTableAccount, PublicKey } from "@solana/web3.js";

const FLASH_PROGRAM_ID = "FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9";

async function main() {
  const programId = new PublicKey(FLASH_PROGRAM_ID);
  console.log("Fetching recent signatures for", FLASH_PROGRAM_ID, "...\n");

  const sigs = await connection.getSignaturesForAddress(programId, { limit: 30 });
  if (!sigs.length) {
    console.error("No transactions found for FLASH program.");
    process.exit(1);
  }

  for (const { signature } of sigs) {
    const tx = await connection.getTransaction(signature, {
      maxSupportedTransactionVersion: 0,
    });
    if (!tx?.transaction) continue;
    const msg = tx.transaction.message;
    let accountKeys;
    if (msg.version === "v0") {
      const altAddresses = msg.addressTableLookups.map((l) => l.accountKey);
      const altAccounts = await Promise.all(
        altAddresses.map((k) => connection.getAddressLookupTable(k))
      );
      const alts = altAccounts
        .map((r) => r.value)
        .filter((a): a is AddressLookupTableAccount => a != null);
      accountKeys = msg.getAccountKeys({ addressLookupTableAccounts: alts });
    } else {
      accountKeys = msg.getAccountKeys();
    }
    const keyStrings: string[] = [];
    for (let i = 0; i < accountKeys.length; i++) {
      keyStrings.push(accountKeys.get(i)!.toBase58());
    }
    const instructions = msg.compiledInstructions;
    for (let i = 0; i < instructions.length; i++) {
      const ix = instructions[i];
      const progIdx = ix.programIdIndex;
      if (progIdx >= keyStrings.length) continue;
      const progId = keyStrings[progIdx];
      if (progId === FLASH_PROGRAM_ID) {
        const ok = !tx.meta?.err;
        console.log("Tx:", signature, ok ? "(success)" : "(failed)");
        console.log("\n--- FLASH instruction index", i, "---");
        console.log("Account key count:", ix.accountKeyIndexes.length);
        ix.accountKeyIndexes.forEach((idx: number, pos: number) => {
          console.log(`  ${pos}: ${keyStrings[idx] ?? "?"}`);
        });
        console.log("\nInstruction data (hex):", Buffer.from(ix.data).toString("hex"));
        process.exit(0);
      }
    }
  }
  console.error("No FLASH instruction found in", sigs.length, "txs.");
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
