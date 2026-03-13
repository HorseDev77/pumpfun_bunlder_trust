import "dotenv/config";
import { PublicKey } from "@solana/web3.js";

const FLASH = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");
const VAULT = new PublicKey("VAULTkV5rgY9WqZtvaMHvctrKMwQw8bCfSJF4nga2D4");

// 29-account txs: [0]=payer, [1]=referral?, [2]=fee
const TX_29 = [
  {
    pos0: new PublicKey("JAqz7qwRVxeGTLgMnCrvd9UpcR17iL6q3g4ajnrdQvoP"),
    pos1: new PublicKey("JAd6FWKKEhyGxn1Ge9acEFnArJY78xGBnqJbhHBdx5R4"),
    pos2: new PublicKey("DKyUs1xXMDy8Z11zNsLnUg3dy9HZf6hYZidB6WodcaGy"),
    pos24: new PublicKey("HkJYryz2BNeMQfuuSWDYktWt5fZLV26eK6nqu7EJycoG"),
    pos25: new PublicKey("BxBuNqy6RwFm1muBmw2cwbEpvDgbf78zNYAWgDS23sLP"),
  },
  {
    pos0: new PublicKey("8eJWJxeMn1tfGxVkjwGitY55x4EbBgNc8CKEXi8qDfZo"),
    pos1: new PublicKey("87qtJHLCDwH9XjdM9zKpSAyTN8brmok5YmSNNVUNEmEF"),
    pos2: new PublicKey("8vFGAKdwpn4hk7kc1cBgfWZzpyW3MEMDATDzVZhddeQb"),
    pos24: new PublicKey("2ApLdwLrGayEmxgpLX9BTR47Q2QprfMg5SpjrLeaK8s7"),
    pos25: new PublicKey("ERCFjZxvgcPhYofSugYahca2JojBsj9DABXiaawzASyL"),
  },
];

// 31-account tx: [0]=payer, [1]=payer, [2]=fee
const TX_31 = [
  {
    pos0: new PublicKey("9Rd5mmSh1jewtq6JWdyPTftxAttHiaxM2U9gJUEeM1mY"),
    pos1: new PublicKey("9Rd5mmSh1jewtq6JWdyPTftxAttHiaxM2U9gJUEeM1mY"), // same as pos0
    pos2: new PublicKey("4FobGn5ZWYquoJkxMzh2VUAWvV36xMgxQ3M7uG1pGGhd"),
    pos26: new PublicKey("EqGzowSp6cKAsMSRyyrFTaBxnZEVeNY81LC18YFy8Cx9"),
    pos27: new PublicKey("HncFpdvVht8BDdui3iJ11Eapw7r4tbZT8vx4EdaN4ifW"),
  },
];

function tryPDA(program: PublicKey, seeds: (Buffer | Uint8Array)[]): PublicKey | null {
  try { return PublicKey.findProgramAddressSync(seeds, program)[0]; }
  catch { return null; }
}

function testAll(label: string, program: PublicKey, seedsFn: (tx: any) => (Buffer | Uint8Array)[], targets: { tx: any, target: PublicKey }[]) {
  let match = true;
  for (const { tx, target } of targets) {
    const pda = tryPDA(program, seedsFn(tx));
    if (!pda || !pda.equals(target)) { match = false; break; }
  }
  if (match) console.log(`  MATCH: ${label}`);
}

function main() {
  const allStrings = [
    "", "user", "state", "referral", "fee", "account", "flash", "vault",
    "cashback", "rewards", "rebate", "ref", "config", "discount", "tier",
    "user_state", "flash_user", "user_account", "referral_state",
    "user_referral", "swap", "swap_state", "flash_state", "user_vault",
    "referred", "points", "trade", "trader", "affiliate",
  ];

  // For 29-format, test pos24 (FLASH PDA)
  console.log("=== 29-format pos24 (FLASH PDA), testing with pos1 as key ===");
  const targets24 = TX_29.map(tx => ({ tx, target: tx.pos24 }));
  
  for (const s of allStrings) {
    // PDA(FLASH, [str, pos1])
    testAll(`PDA(FLASH,[\"${s}\",pos1])`, FLASH, 
      (tx) => s ? [Buffer.from(s), tx.pos1.toBuffer()] : [tx.pos1.toBuffer()],
      targets24);
    // PDA(FLASH, [str, pos0, pos1])
    testAll(`PDA(FLASH,[\"${s}\",pos0,pos1])`, FLASH,
      (tx) => s ? [Buffer.from(s), tx.pos0.toBuffer(), tx.pos1.toBuffer()] : [tx.pos0.toBuffer(), tx.pos1.toBuffer()],
      targets24);
    // PDA(FLASH, [str, pos1, pos0])
    if (s) testAll(`PDA(FLASH,[\"${s}\",pos1,pos0])`, FLASH,
      (tx) => [Buffer.from(s), tx.pos1.toBuffer(), tx.pos0.toBuffer()],
      targets24);
    // PDA(FLASH, [str, pos2])
    testAll(`PDA(FLASH,[\"${s}\",pos2])`, FLASH,
      (tx) => s ? [Buffer.from(s), tx.pos2.toBuffer()] : [tx.pos2.toBuffer()],
      targets24);
    // PDA(FLASH, [str, pos0, pos2])
    if (s) testAll(`PDA(FLASH,[\"${s}\",pos0,pos2])`, FLASH,
      (tx) => [Buffer.from(s), tx.pos0.toBuffer(), tx.pos2.toBuffer()],
      targets24);
  }

  // For 29-format, test pos25 (VAULT PDA)
  console.log("\n=== 29-format pos25 (VAULT PDA), testing with pos1 as key ===");
  const targets25 = TX_29.map(tx => ({ tx, target: tx.pos25 }));
  
  for (const s of allStrings) {
    testAll(`PDA(VAULT,[\"${s}\",pos1])`, VAULT,
      (tx) => s ? [Buffer.from(s), tx.pos1.toBuffer()] : [tx.pos1.toBuffer()],
      targets25);
    testAll(`PDA(VAULT,[\"${s}\",pos0])`, VAULT,
      (tx) => s ? [Buffer.from(s), tx.pos0.toBuffer()] : [tx.pos0.toBuffer()],
      targets25);
    testAll(`PDA(VAULT,[\"${s}\",pos0,pos1])`, VAULT,
      (tx) => s ? [Buffer.from(s), tx.pos0.toBuffer(), tx.pos1.toBuffer()] : [tx.pos0.toBuffer(), tx.pos1.toBuffer()],
      targets25);
    testAll(`PDA(VAULT,[\"${s}\",pos1,pos0])`, VAULT,
      (tx) => s ? [Buffer.from(s), tx.pos1.toBuffer(), tx.pos0.toBuffer()] : [tx.pos1.toBuffer(), tx.pos0.toBuffer()],
      targets25);
    testAll(`PDA(VAULT,[\"${s}\",pos2])`, VAULT,
      (tx) => s ? [Buffer.from(s), tx.pos2.toBuffer()] : [tx.pos2.toBuffer()],
      targets25);
    if (s) testAll(`PDA(VAULT,[\"${s}\",pos0,pos2])`, VAULT,
      (tx) => [Buffer.from(s), tx.pos0.toBuffer(), tx.pos2.toBuffer()],
      targets25);
  }

  // For 31-format, test pos26 (FLASH PDA) - [1]=[0] so try with pos0 and pos2
  console.log("\n=== 31-format pos26 (FLASH PDA), pos0=pos1 ===");
  const t31_flash = [{ tx: TX_31[0], target: TX_31[0].pos26 }];
  for (const s of allStrings) {
    testAll(`PDA(FLASH,[\"${s}\",pos0])`, FLASH,
      (tx) => s ? [Buffer.from(s), tx.pos0.toBuffer()] : [tx.pos0.toBuffer()],
      t31_flash);
    testAll(`PDA(FLASH,[\"${s}\",pos2])`, FLASH,
      (tx) => s ? [Buffer.from(s), tx.pos2.toBuffer()] : [tx.pos2.toBuffer()],
      t31_flash);
    if (s) testAll(`PDA(FLASH,[\"${s}\",pos0,pos2])`, FLASH,
      (tx) => [Buffer.from(s), tx.pos0.toBuffer(), tx.pos2.toBuffer()],
      t31_flash);
  }

  console.log("\nDone. (If no matches, seeds use unknown/complex derivation)");
}

main();
