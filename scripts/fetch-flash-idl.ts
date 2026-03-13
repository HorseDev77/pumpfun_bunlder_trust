/**
 * Fetch the IDL for the FLASH (Axiom) program and also try to decode
 * a recent transaction to get the exact account layout.
 */
import "dotenv/config";
import { connection } from "../config.js";
import { PublicKey, AddressLookupTableAccount } from "@solana/web3.js";
import { BorshCoder } from "@coral-xyz/anchor";

const FLASH_PROGRAM_ID = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");

// Anchor stores IDL at a PDA derived from the program ID
async function findIdlAddress(programId: PublicKey): Promise<PublicKey> {
  const base = PublicKey.findProgramAddressSync([], programId)[0];
  return await PublicKey.createWithSeed(base, "anchor:idl", programId);
}

async function main() {
  // 1. Try to fetch IDL account
  console.log("=== Attempting to fetch IDL ===");
  const idlAddr = await findIdlAddress(FLASH_PROGRAM_ID);
  console.log("IDL address:", idlAddr.toBase58());
  const idlAccount = await connection.getAccountInfo(idlAddr);
  if (idlAccount) {
    console.log("IDL account found! Size:", idlAccount.data.length);
    // Anchor IDL format: 8-byte discriminator, then 4-byte length, then zlib-compressed JSON
    const dataLen = idlAccount.data.readUInt32LE(8);
    console.log("Compressed IDL data length:", dataLen);
    const compressedData = idlAccount.data.slice(12, 12 + dataLen);
    try {
      const zlib = await import("zlib");
      const inflated = zlib.inflateSync(compressedData);
      const idlJson = JSON.parse(inflated.toString("utf8"));
      console.log("\n=== IDL ===");
      console.log(JSON.stringify(idlJson, null, 2));
    } catch (e) {
      console.log("Failed to decompress IDL:", e);
      console.log("Raw data (first 200 bytes hex):", idlAccount.data.slice(0, 200).toString("hex"));
    }
  } else {
    console.log("No IDL account found for FLASH program.");
  }

  // 2. Try fetching a tx that references FLASH via getSignaturesForAddress
  console.log("\n=== Fetching recent FLASH transactions ===");
  const sigs = await connection.getSignaturesForAddress(FLASH_PROGRAM_ID, { limit: 50 });
  console.log("Found", sigs.length, "signatures");

  for (const { signature } of sigs) {
    console.log("\nChecking tx:", signature);
    const tx = await connection.getTransaction(signature, {
      maxSupportedTransactionVersion: 0,
    });
    if (!tx?.transaction) { console.log("  No transaction data"); continue; }

    const msg = tx.transaction.message;
    let accountKeys;
    const hasALTs = "addressTableLookups" in msg && (msg as any).addressTableLookups?.length > 0;
    console.log("  version:", msg.version, "hasALTs:", hasALTs);
    try {
      if (hasALTs) {
        const altAddresses = (msg as any).addressTableLookups.map((l: any) => l.accountKey);
        console.log("  ALT addresses:", altAddresses.map(a => a.toBase58()));
        const altResults: (AddressLookupTableAccount | null)[] = [];
        for (const addr of altAddresses) {
          try {
            const res = await connection.getAddressLookupTable(addr);
            altResults.push(res.value);
            if (res.value) {
              console.log("  ALT", addr.toBase58(), "resolved, entries:", res.value.state.addresses.length);
            } else {
              console.log("  ALT", addr.toBase58(), "NOT FOUND");
            }
          } catch (e: any) {
            console.log("  ALT", addr.toBase58(), "error:", e.message);
            altResults.push(null);
          }
        }
        const alts = altResults.filter((a): a is AddressLookupTableAccount => a != null);
        accountKeys = msg.getAccountKeys({ addressLookupTableAccounts: alts });
      } else {
        accountKeys = msg.getAccountKeys();
      }
    } catch (e: any) {
      console.log("  Error resolving account keys:", e.message);
      continue;
    }

    const keyStrings: string[] = [];
    for (let i = 0; i < accountKeys.length; i++) {
      keyStrings.push(accountKeys.get(i)!.toBase58());
    }

    // Check compiled instructions
    const instructions = msg.compiledInstructions;
    for (let i = 0; i < instructions.length; i++) {
      const ix = instructions[i];
      const progIdx = ix.programIdIndex;
      if (progIdx >= keyStrings.length) continue;
      const progId = keyStrings[progIdx];
      if (progId === FLASH_PROGRAM_ID.toBase58()) {
        const ok = !tx.meta?.err;
        console.log("  FOUND FLASH ix at index", i, ok ? "(SUCCESS)" : "(FAILED)");
        console.log("  Account key count:", ix.accountKeyIndexes.length);
        ix.accountKeyIndexes.forEach((idx: number, pos: number) => {
          console.log(`    ${pos}: ${keyStrings[idx] ?? "UNKNOWN"}`);
        });
        console.log("  Data (hex):", Buffer.from(ix.data).toString("hex"));
        if (ok && ix.accountKeyIndexes.length > 15) {
          console.log("\n=== FOUND SUCCESSFUL BUY TX ===");
          // Don't exit, collect more samples
        }
      }
    }

    // Also check inner instructions (CPI)
    if (tx.meta?.innerInstructions) {
      for (const inner of tx.meta.innerInstructions) {
        for (const iix of inner.instructions) {
          const progId = keyStrings[iix.programIdIndex];
          if (progId === FLASH_PROGRAM_ID.toBase58()) {
            console.log("  FOUND FLASH in INNER ix (CPI), outer ix index:", inner.index);
            console.log("  Account count:", iix.accounts.length);
            iix.accounts.forEach((idx: number, pos: number) => {
              console.log(`    ${pos}: ${keyStrings[idx] ?? "UNKNOWN"}`);
            });
          }
        }
      }
    }

    // Show all program IDs used
    const progs = new Set<string>();
    for (const ix of instructions) {
      progs.add(keyStrings[ix.programIdIndex]);
    }
    console.log("  Programs used:", [...progs].join(", "));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
