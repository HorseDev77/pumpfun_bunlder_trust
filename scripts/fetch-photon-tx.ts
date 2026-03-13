import "dotenv/config";
import { connection } from "../config.js";
import { PublicKey, AddressLookupTableAccount } from "@solana/web3.js";
import bs58 from "bs58";

const PHOTON_PROGRAM_ID = new PublicKey("BSfD6SHZigAfDWSjzD5Q41jw8LmKwtmjskPH9XW1mrRW");

async function main() {
  const sigs = await connection.getSignaturesForAddress(PHOTON_PROGRAM_ID, { limit: 100 });
  console.log("Found", sigs.length, "Photon signatures");

  for (const { signature } of sigs) {
    const tx = await connection.getTransaction(signature, {
      maxSupportedTransactionVersion: 0,
    });
    if (!tx?.transaction) continue;
    // include both successful and failed txs for analysis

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

    for (let i = 0; i < msg.compiledInstructions.length; i++) {
      const ix = msg.compiledInstructions[i];
      if (keyStrings[ix.programIdIndex] !== PHOTON_PROGRAM_ID.toBase58()) continue;
      if (ix.accountKeyIndexes.length < 15) continue;

      const txErr = tx.meta?.err;
      const discHex = Buffer.from(ix.data).subarray(0, 8).toString("hex");
      const isBuy = discHex === "52e177e74e1d2d46";
      const isSell = discHex === "5d583c225b1256c5";
      const typeLabel = isBuy ? "BUY" : isSell ? "SELL" : "UNKNOWN(" + discHex + ")";
      
      // Only print BUY transactions (or unknown)
      if (isSell) continue;
      
      console.log(`\n=== Photon ${typeLabel} (${txErr ? "FAILED: " + JSON.stringify(txErr) : "SUCCESS"}) ===`);
      console.log("Tx:", signature);
      console.log("Account count:", ix.accountKeyIndexes.length);
      ix.accountKeyIndexes.forEach((idx: number, pos: number) => {
        console.log(`  ${pos}: ${keyStrings[idx]}`);
      });
      const dataHex = Buffer.from(ix.data).toString("hex");
      console.log("Data (hex):", dataHex);
      console.log("Data length:", ix.data.length);

      // Decode data
      const d = Buffer.from(ix.data);
      console.log("Discriminator:", d.subarray(0, 8).toString("hex"));
      if (d.length >= 40) {
        console.log("Field 1 (timestamp?):", d.readBigUInt64LE(8).toString());
        console.log("Field 2:", d.readBigUInt64LE(16).toString());
        console.log("Field 3:", d.readBigUInt64LE(24).toString());
        console.log("Field 4:", d.readBigUInt64LE(32).toString());
      }

      // Show relevant logs
      if (tx.meta?.logMessages) {
        const relevant = tx.meta.logMessages.filter(l =>
          l.includes("Right:") || l.includes("Left:") || l.includes("max_sol_cost") || l.includes("SlippageExceeded") || l.includes("Overflow")
        );
        if (relevant.length > 0) {
          console.log("Relevant logs:", relevant);
        }
      }

      // Show inner instructions
      if (tx.meta?.innerInstructions) {
        for (const inner of tx.meta.innerInstructions) {
          if (inner.index !== i) continue;
          console.log("\nInner CPI calls:");
          for (let j = 0; j < inner.instructions.length; j++) {
            const iix = inner.instructions[j];
            const prog = keyStrings[iix.programIdIndex] ?? "UNKNOWN";
            console.log(`  Inner ${j}: prog=${prog} accounts=${iix.accounts.length}`);
            if (prog === "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P" && iix.accounts.length > 10) {
              try {
                const d = Buffer.from(bs58.decode((iix as any).data));
                console.log(`    Pump CPI data hex: ${d.toString("hex")}`);
                if (d.length >= 24) {
                  console.log(`    Pump discriminator: ${d.subarray(0, 8).toString("hex")}`);
                  console.log(`    Pump amount (tokens): ${d.readBigUInt64LE(8).toString()}`);
                  console.log(`    Pump max_sol_cost: ${d.readBigUInt64LE(16).toString()}`);
                }
              } catch (e) {
                // try alternate approach
                console.log(`    data available: ${!!(iix as any).data}`);
              }
            }
          }
        }
      }

    }
  }
}

main().catch(console.error);
