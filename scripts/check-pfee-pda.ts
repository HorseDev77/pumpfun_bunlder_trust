import "dotenv/config";
import { connection } from "../config.js";
import { PublicKey } from "@solana/web3.js";

const PFEE = new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
const PUMP = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const FLASH = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");
const GZ9V = new PublicKey("Gz9VPiSLQYbvKyb3jZPjNfyA6n4T4qVFUuAukgL964nL");
const VAULT = new PublicKey("VAULTkV5rgY9WqZtvaMHvctrKMwQw8bCfSJF4nga2D4");

const payer = new PublicKey("BfMcZogtQ85F6hWo6x3eE3i9jKq4zoMNkTWstNnvfwXs");
const target6 = "4SrTT5XM9BtmyFSjCGDzoPQPJHnF43TNP871z27bA4Ft";

const tails = [
  ["BfFX9rUm8qTZiZjmeq9BktWVTNuG3YWMc5AvkrCKJike", "pos26"],
  ["BeGDFwBB3WCjtKpsCFqZtg8Fp78q5LijMZUKsTfrzkiq", "pos27"],
  ["HNrWKzKrqKnXKvnRuLB64EEqZcEvHqVTuD2A2Mn9LLFU", "pos28"],
  ["FRod7GjP9HEPavpgqWfmCmaaC7VRz5tdg5NDKrJTBuT5", "pos29"],
];

async function main() {
  // Try fee program PDAs with payer
  const prefixes = [
    "fee_account", "user_fee", "fee_state", "user_fee_state",
    "fee_config", "user", "account", "state", "fee",
    "user_account", "fee_tracker", "user_fee_tracker",
    "user_volume", "volume", "discount", "tier",
    "referral", "fee_discount", "fee_tier",
  ];

  console.log("=== Trying pfee PDAs with payer ===");
  for (const prefix of prefixes) {
    try {
      const [pda] = PublicKey.findProgramAddressSync(
        [Buffer.from(prefix), payer.toBuffer()], PFEE
      );
      if (pda.toBase58() === target6) {
        console.log(`MATCH! PDA(pfee, ["${prefix}", payer])`);
      }
    } catch {}
  }

  // Try with payer + program combos
  for (const prefix of prefixes) {
    for (const prog of [PUMP, FLASH, GZ9V]) {
      try {
        const [pda] = PublicKey.findProgramAddressSync(
          [Buffer.from(prefix), payer.toBuffer(), prog.toBuffer()], PFEE
        );
        if (pda.toBase58() === target6) {
          console.log(`MATCH! PDA(pfee, ["${prefix}", payer, ${prog.toBase58().slice(0,8)}])`);
        }
      } catch {}
      try {
        const [pda] = PublicKey.findProgramAddressSync(
          [Buffer.from(prefix), prog.toBuffer(), payer.toBuffer()], PFEE
        );
        if (pda.toBase58() === target6) {
          console.log(`MATCH! PDA(pfee, ["${prefix}", ${prog.toBase58().slice(0,8)}, payer])`);
        }
      } catch {}
    }
  }

  // Try just payer as seed
  try {
    const [pda] = PublicKey.findProgramAddressSync([payer.toBuffer()], PFEE);
    if (pda.toBase58() === target6) console.log("MATCH! PDA(pfee, [payer])");
  } catch {}

  // Check FLASH PDAs for 5vPN and pos26
  console.log("\n=== Trying FLASH PDAs for pos25 (5vPN) and pos26 ===");
  const flashTarget25 = "5vPNE6VFyXmCmzmWotdxmRk57LEWiXxuAfZL3hKbi2LH";
  const flashTarget26 = tails[0][0];
  for (const prefix of ["authority", "signer", "state", "global", "config", "vault", "escrow", "fee", "program_authority"]) {
    try {
      const [pda] = PublicKey.findProgramAddressSync([Buffer.from(prefix)], FLASH);
      if (pda.toBase58() === flashTarget25) console.log(`5vPN = PDA(FLASH, ["${prefix}"])`);
      if (pda.toBase58() === flashTarget26) console.log(`pos26 = PDA(FLASH, ["${prefix}"])`);
    } catch {}
  }

  // Check VAULT PDAs
  console.log("\n=== Trying VAULT PDAs for pos27-29 ===");
  for (const [addr, name] of tails.slice(1)) {
    for (const prefix of ["vault", "state", "user", "config", "authority", "escrow", "account"]) {
      try {
        const [pda] = PublicKey.findProgramAddressSync(
          [Buffer.from(prefix), payer.toBuffer()], VAULT
        );
        if (pda.toBase58() === addr) console.log(`${name} = PDA(VAULT, ["${prefix}", payer])`);
      } catch {}
      try {
        const [pda] = PublicKey.findProgramAddressSync(
          [Buffer.from(prefix)], VAULT
        );
        if (pda.toBase58() === addr) console.log(`${name} = PDA(VAULT, ["${prefix}"])`);
      } catch {}
    }
    try {
      const [pda] = PublicKey.findProgramAddressSync([payer.toBuffer()], VAULT);
      if (pda.toBase58() === addr) console.log(`${name} = PDA(VAULT, [payer])`);
    } catch {}
  }

  console.log("\nDone.");
}
main().catch(console.error);
