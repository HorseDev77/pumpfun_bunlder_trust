/**
 * Check account data for FLASH-related accounts to find patterns.
 * Also try to find seed strings in the FLASH program binary.
 */
import "dotenv/config";
import { Connection, PublicKey } from "@solana/web3.js";

const RPC = process.env.RPC_ENDPOINT!;
const conn = new Connection(RPC, "confirmed");
const FLASH = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");
const VAULT = new PublicKey("VAULTkV5rgY9WqZtvaMHvctrKMwQw8bCfSJF4nga2D4");

const accounts = [
  { label: "pos6 (mint 9FYcJ)", key: "5xb9Hm4t7D9uYzNjSxhz1FoY5ZtQwaXFRukzPZrPXzs4" },
  { label: "pos6 (mint AtE2u)", key: "dFB7NPnHBsTzJHPzDRb5SMyrZGcXFdZDerqdDNrgNdv" },
  { label: "pos6 (mint 35VPx)", key: "4CN6BULbgFoNR3P8KrbqDUwV94toKr45NWfuydGxWJbt" },
  { label: "pos6 (mint G11EL)", key: "4u2y1ZPMAEqh97A8x2z3uzvjnb36mkjNzdvXAYmsPLEE" },
  { label: "flashPda 5vPN", key: "5vPNE6VFyXmCmzmWotdxmRk57LEWiXxuAfZL3hKbi2LH" },
  { label: "flashPda ECDrS", key: "ECDrSz47nXihe5kyK4oWEePPsPi9qz6u5d6Fa2sDj3uM" },
  { label: "flashPda EqGzo", key: "EqGzowSp6cKAsMSRyyrFTaBxnZEVeNY81LC18YFy8Cx9" },
  { label: "flashPda 3Tu1Y", key: "3Tu1Y9aNveLFN4WTAwnAwXL6tbUp5MMe3RxyybG4jTAS" },
  { label: "vaultPda 4sMZF", key: "4sMZFWTXjbhqj8Bk5qjhPgJ6kU5L2GYp4wAwpWFbktvc" },
  { label: "vaultPda D7ySy", key: "D7ySyibgSZyEGzXmXmZgFbSHEmngMXHswHrr7ZnwK49E" },
  { label: "vaultPda Fjz1N", key: "Fjz1N9RR7s8ahEDEbEsF4icnEEBowoQTW5GE8tcL31pr" },
  { label: "GZ9V router", key: "Gz9VPiSLQYbvKyb3jZPjNfyA6n4T4qVFUuAukgL964nL" },
];

async function main() {
  console.log("=== Account Data Analysis ===\n");

  for (const { label, key } of accounts) {
    const pubkey = new PublicKey(key);
    const info = await conn.getAccountInfo(pubkey);
    if (!info) {
      console.log(`${label} (${key.slice(0, 12)}...): NOT FOUND`);
      continue;
    }
    console.log(`${label} (${key.slice(0, 12)}...):`);
    console.log(`  owner: ${info.owner.toBase58()}`);
    console.log(`  data length: ${info.data.length}`);
    console.log(`  executable: ${info.executable}`);
    console.log(`  lamports: ${info.lamports}`);
    if (info.data.length > 0 && info.data.length <= 200) {
      console.log(`  data (hex): ${info.data.toString("hex")}`);
      const ascii = info.data.toString("ascii").replace(/[^\x20-\x7e]/g, ".");
      console.log(`  data (ascii): ${ascii}`);
    } else if (info.data.length > 200) {
      console.log(`  data first 100 (hex): ${info.data.subarray(0, 100).toString("hex")}`);
    }
    console.log();
  }

  // Try to download FLASH program data to search for seed strings
  console.log("=== FLASH Program Binary - Seed String Search ===");
  const programAcct = await conn.getAccountInfo(FLASH);
  if (programAcct) {
    console.log(`FLASH account: executable=${programAcct.executable}, data=${programAcct.data.length} bytes`);
    if (programAcct.executable) {
      // Get the programdata address
      if (programAcct.data.length >= 36) {
        const programDataAddr = new PublicKey(programAcct.data.subarray(4, 36));
        console.log(`Program data address: ${programDataAddr.toBase58()}`);
        const pdAcct = await conn.getAccountInfo(programDataAddr);
        if (pdAcct) {
          console.log(`Program data: ${pdAcct.data.length} bytes`);
          const binary = pdAcct.data;
          // Search for ASCII strings that could be PDA seeds
          const minLen = 3;
          const maxLen = 40;
          const foundStrings = new Set<string>();
          let current = "";
          for (let i = 0; i < binary.length; i++) {
            const ch = binary[i];
            if (ch >= 0x20 && ch < 0x7f) {
              current += String.fromCharCode(ch);
            } else {
              if (current.length >= minLen && current.length <= maxLen) {
                foundStrings.add(current);
              }
              current = "";
            }
          }
          if (current.length >= minLen) foundStrings.add(current);

          // Filter for likely PDA seed candidates
          const seedCandidates = [...foundStrings].filter(s =>
            /^[a-z_]+$/.test(s) && s.length >= 3 && s.length <= 30
          ).sort();
          console.log(`\nFound ${seedCandidates.length} potential PDA seed strings:`);
          for (const s of seedCandidates) {
            console.log(`  "${s}"`);
          }

          // Now try these as seeds for pos[6] derivation
          console.log("\n=== Testing found strings as seeds ===");
          const pos6Targets = [
            { mint: new PublicKey("9FYcJq8EijcBPRhCX5vHeL4PxXkcpJW9YdUH9vyDpump"), target: new PublicKey("5xb9Hm4t7D9uYzNjSxhz1FoY5ZtQwaXFRukzPZrPXzs4") },
            { mint: new PublicKey("AtE2usUG5jdHdyGxpVTsEBwCLrTCnUG7AvneG7iXpump"), target: new PublicKey("dFB7NPnHBsTzJHPzDRb5SMyrZGcXFdZDerqdDNrgNdv") },
          ];

          const flashPdaTargets = [
            { fee: new PublicKey("76sxKrPtgoJHDJvxwFHqb3cAXWfRHFLe3VpKcLCAHSEf"), target: new PublicKey("ECDrSz47nXihe5kyK4oWEePPsPi9qz6u5d6Fa2sDj3uM") },
            { fee: new PublicKey("DYVeNgXGLAhZdeLMMYnCw1nPnMxkBN7fJnNpHmizTrrF"), target: new PublicKey("BfFX9rUm8qTZiZjmeq9BktWVTNuG3YWMc5AvkrCKJike") },
          ];

          for (const seed of seedCandidates) {
            // Test pos[6]: PDA(FLASH/VAULT/GZ9V, [seed, mint])
            for (const prog of [FLASH, VAULT, new PublicKey("Gz9VPiSLQYbvKyb3jZPjNfyA6n4T4qVFUuAukgL964nL")]) {
              let allMatch = true;
              for (const { mint, target } of pos6Targets) {
                try {
                  const [pda] = PublicKey.findProgramAddressSync([Buffer.from(seed), mint.toBuffer()], prog);
                  if (!pda.equals(target)) { allMatch = false; break; }
                } catch { allMatch = false; break; }
              }
              if (allMatch) {
                const pn = prog.equals(FLASH) ? "FLASH" : prog.equals(VAULT) ? "VAULT" : "GZ9V";
                console.log(`  *** POS6 MATCH: PDA(${pn}, ["${seed}", mint])`);
              }
            }

            // Test flashPda: PDA(FLASH/VAULT, [seed, fee])
            for (const prog of [FLASH, VAULT]) {
              let allMatch = true;
              for (const { fee, target } of flashPdaTargets) {
                try {
                  const [pda] = PublicKey.findProgramAddressSync([Buffer.from(seed), fee.toBuffer()], prog);
                  if (!pda.equals(target)) { allMatch = false; break; }
                } catch { allMatch = false; break; }
              }
              if (allMatch) {
                const pn = prog.equals(FLASH) ? "FLASH" : "VAULT";
                console.log(`  *** FLASHPDA MATCH: PDA(${pn}, ["${seed}", fee])`);
              }
            }
          }
        }
      }
    }
  }

  console.log("\nDone.");
}

main().catch(console.error);
