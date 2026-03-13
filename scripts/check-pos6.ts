import "dotenv/config";
import { connection } from "../config.js";
import { PublicKey } from "@solana/web3.js";

const GZ9V = new PublicKey("Gz9VPiSLQYbvKyb3jZPjNfyA6n4T4qVFUuAukgL964nL");
const mint = new PublicKey("6fTMY2jhKEmNS9C4w4ZvNMFLNBSLehccbf5vu9UGiiEe");
const target = "4SrTT5XM9BtmyFSjCGDzoPQPJHnF43TNP871z27bA4Ft";
const FLASH = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");
const PUMP = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const bc = new PublicKey("EZJe38bxP1CX6P1A5iAR4PwZFLF3wh8sKpAD1F9vGjzF");

async function main() {
  const info = await connection.getAccountInfo(new PublicKey(target));
  if (info) {
    console.log("Position 6 owner:", info.owner.toBase58(), "data:", info.data.length, "exec:", info.executable);
  } else {
    console.log("Position 6 NOT FOUND on chain");
  }

  // Try PDA derivations from Gz9V program
  const programs = [GZ9V, FLASH, PUMP];
  const progNames = ["Gz9V", "FLASH", "PUMP"];
  const seedCombos: [string, Buffer[]][] = [
    ["[mint]", [mint.toBuffer()]],
    ["[bc]", [bc.toBuffer()]],
    ["[]", []],
    ["['bonding-curve', mint]", [Buffer.from("bonding-curve"), mint.toBuffer()]],
    ["['vault', mint]", [Buffer.from("vault"), mint.toBuffer()]],
    ["['authority', mint]", [Buffer.from("authority"), mint.toBuffer()]],
    ["['escrow']", [Buffer.from("escrow")]],
    ["['escrow', mint]", [Buffer.from("escrow"), mint.toBuffer()]],
    ["['sol_vault', mint]", [Buffer.from("sol_vault"), mint.toBuffer()]],
    ["['wsol', mint]", [Buffer.from("wsol"), mint.toBuffer()]],
    ["['token_vault', mint]", [Buffer.from("token_vault"), mint.toBuffer()]],
    ["['pool', mint]", [Buffer.from("pool"), mint.toBuffer()]],
    ["['swap', mint]", [Buffer.from("swap"), mint.toBuffer()]],
    ["['user', mint]", [Buffer.from("user"), mint.toBuffer()]],
    ["['order', mint]", [Buffer.from("order"), mint.toBuffer()]],
    ["['route', mint]", [Buffer.from("route"), mint.toBuffer()]],
    ["['buy', mint]", [Buffer.from("buy"), mint.toBuffer()]],
  ];

  for (let p = 0; p < programs.length; p++) {
    for (const [label, seeds] of seedCombos) {
      try {
        const [pda] = PublicKey.findProgramAddressSync(seeds, programs[p]);
        if (pda.toBase58() === target) {
          console.log(`MATCH! ${target} = PDA(${progNames[p]}, ${label})`);
        }
      } catch {}
    }
  }

  // Check tail accounts 26-29
  const tails = [
    "BfFX9rUm8qTZiZjmeq9BktWVTNuG3YWMc5AvkrCKJike",
    "BeGDFwBB3WCjtKpsCFqZtg8Fp78q5LijMZUKsTfrzkiq",
    "HNrWKzKrqKnXKvnRuLB64EEqZcEvHqVTuD2A2Mn9LLFU",
    "FRod7GjP9HEPavpgqWfmCmaaC7VRz5tdg5NDKrJTBuT5",
  ];
  console.log("\nTail accounts (positions 26-29):");
  for (const addr of tails) {
    const info = await connection.getAccountInfo(new PublicKey(addr));
    console.log(`  ${addr}: ${info ? "owner=" + info.owner.toBase58() + " data=" + info.data.length : "NOT FOUND"}`);
  }

  // Check 5vPN
  const flashState = new PublicKey("5vPNE6VFyXmCmzmWotdxmRk57LEWiXxuAfZL3hKbi2LH");
  try {
    const [pda] = PublicKey.findProgramAddressSync([], FLASH);
    console.log("\nPDA(FLASH, []):", pda.toBase58(), "matches 5vPN?", pda.equals(flashState));
  } catch {}

  // Check if position 6 is a creator vault PDA from bonding curve creator
  const bcInfo = await connection.getAccountInfo(bc);
  if (bcInfo) {
    console.log("\nBonding curve data length:", bcInfo.data.length, "owner:", bcInfo.owner.toBase58());
  }
}
main().catch(console.error);
