/**
 * Focused PDA derivation for FLASH positions [6] (userFeeState) and [7] (creatorVaultFlash).
 * Uses data from multi-TX analysis showing userFeeState is per-mint.
 */
import "dotenv/config";
import { Connection, PublicKey, AddressLookupTableAccount } from "@solana/web3.js";

const RPC = process.env.RPC_ENDPOINT!;
const conn = new Connection(RPC, "confirmed");
const FLASH = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");
const VAULT = new PublicKey("VAULTkV5rgY9WqZtvaMHvctrKMwQw8bCfSJF4nga2D4");
const GZ9V = new PublicKey("Gz9VPiSLQYbvKyb3jZPjNfyA6n4T4qVFUuAukgL964nL");
const PUMP = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");

// Data from multi-TX analysis:
// mint → (userFeeState[6], creatorVaultFlash[7], bondingCurve)
const TX_DATA = [
  {
    mint: "9FYcJq8EijcBPRhCX5vHeL4PxXkcpJW9YdUH9vyDpump",
    bc: "CxxJo1VvZnPen8QQEdcuWuPujNLakZeCAiip4439VXYc",
    pos6: "5xb9Hm4t7D9uYzNjSxhz1FoY5ZtQwaXFRukzPZrPXzs4",
    pos7: "", // need to fetch
  },
  {
    mint: "AtE2usUG5jdHdyGxpVTsEBwCLrTCnUG7AvneG7iXpump",
    bc: "36SMpxLujpWsmhPaG68xDZ3R9t9ZhrQjjrNGBAgfw4m8",
    pos6: "dFB7NPnHBsTzJHPzDRb5SMyrZGcXFdZDerqdDNrgNdv",
    pos7: "",
  },
  {
    mint: "35VPx1tm2Evo3MfciEyEpfHezJLZ3ZtSu1Z4QTj6pump",
    bc: "5qs4DR53QYS8o7KjECSMF3QCjnZV7r4LXbyunCEhw7uS",
    pos6: "4CN6BULbgFoNR3P8KrbqDUwV94toKr45NWfuydGxWJbt",
    pos7: "",
  },
  {
    mint: "G11ELpCDtGHRnXTwxvnufy3GGnHXfs7tszREA7Nkpump",
    bc: "14aprGfVXw2dGijCZnAAsN5YCXdTK6GUDKojTqUmqbAA",
    pos6: "4u2y1ZPMAEqh97A8x2z3uzvjnb36mkjNzdvXAYmsPLEE",
    pos7: "",
  },
];

// First fetch pos7 values from on-chain
async function fetchPos7() {
  console.log("Fetching pos[7] values from on-chain FLASH buy txs...");
  const sigs = await conn.getSignaturesForAddress(FLASH, { limit: 100 });

  const mintToPos7 = new Map<string, string>();

  for (const sig of sigs) {
    if (sig.err) continue;
    const tx = await conn.getTransaction(sig.signature, {
      maxSupportedTransactionVersion: 0,
      commitment: "confirmed",
    });
    if (!tx) continue;

    const msg = tx.transaction.message;
    let keys;
    try {
      const hasALTs = "addressTableLookups" in msg && (msg as any).addressTableLookups?.length > 0;
      if (hasALTs) {
        const altAddresses = (msg as any).addressTableLookups.map((l: any) => l.accountKey);
        const altResults: (AddressLookupTableAccount | null)[] = [];
        for (const addr of altAddresses) {
          try {
            const res = await conn.getAddressLookupTable(addr);
            altResults.push(res.value);
          } catch { altResults.push(null); }
        }
        const alts = altResults.filter((a): a is AddressLookupTableAccount => a != null);
        keys = msg.getAccountKeys({ addressLookupTableAccounts: alts });
      } else {
        keys = msg.getAccountKeys();
      }
    } catch { continue; }

    for (const ix of msg.compiledInstructions) {
      const programId = keys.get(ix.programIdIndex)!;
      if (!programId.equals(FLASH)) continue;
      if (ix.data[0] !== 0) continue;
      const accs = ix.accountKeyIndexes.map((idx: number) => keys.get(idx)!);
      if (accs.length === 31) {
        const mint = accs[10].toBase58();
        const p7 = accs[7].toBase58();
        if (!mintToPos7.has(mint)) mintToPos7.set(mint, p7);
      }
      break;
    }

    if (mintToPos7.size >= 4) break;
  }

  for (const d of TX_DATA) {
    d.pos7 = mintToPos7.get(d.mint) || "";
  }
}

function tryPDA(program: PublicKey, seeds: (Buffer | Uint8Array)[]): PublicKey | null {
  try { return PublicKey.findProgramAddressSync(seeds, program)[0]; }
  catch { return null; }
}

async function main() {
  await fetchPos7();

  console.log("\n=== TX Data ===");
  for (const d of TX_DATA) {
    console.log(`mint: ${d.mint.slice(0, 12)}, bc: ${d.bc.slice(0, 12)}, pos6: ${d.pos6.slice(0, 12)}, pos7: ${d.pos7.slice(0, 12)}`);
  }

  // Comprehensive seed testing for pos[6] (userFeeState, per-mint)
  const seedPrefixes = [
    "", "user", "state", "fee", "fee_state", "user_fee", "user_fee_state",
    "token", "token_state", "trade", "trade_state", "swap", "swap_state",
    "order", "pool", "route", "route_state", "cashback", "rebate",
    "referral", "referral_state", "config", "tier", "level",
    "flash", "flash_state", "flash_user", "flash_fee", "flash_trade",
    "bonding", "bonding_curve", "curve", "pump", "pump_state",
    "account", "user_account", "buy", "sell", "volume",
    "accumulator", "balance", "position", "market", "pair",
    "metadata", "info", "data", "record", "log", "history",
    "reward", "rewards", "points", "score", "stats",
    "vault", "escrow", "treasury", "reserve",
  ];

  const programs = [
    { name: "FLASH", id: FLASH },
    { name: "VAULT", id: VAULT },
    { name: "GZ9V", id: GZ9V },
  ];

  // Test pos[6] derivation (per-mint)
  console.log("\n=== Pos[6] Derivation Tests (per-mint) ===");
  for (const { name: progName, id: prog } of programs) {
    for (const prefix of seedPrefixes) {
      let allMatch6 = true;
      for (const d of TX_DATA) {
        if (!d.pos6) { allMatch6 = false; break; }
        const mint = new PublicKey(d.mint);
        const bc = new PublicKey(d.bc);
        const target = new PublicKey(d.pos6);

        const seeds = prefix
          ? [Buffer.from(prefix), mint.toBuffer()]
          : [mint.toBuffer()];
        const pda = tryPDA(prog, seeds);
        if (!pda || !pda.equals(target)) { allMatch6 = false; break; }
      }
      if (allMatch6) console.log(`  MATCH pos6: PDA(${progName}, ["${prefix}", mint])`);

      // Also try with bonding curve
      let allMatch6bc = true;
      for (const d of TX_DATA) {
        if (!d.pos6) { allMatch6bc = false; break; }
        const mint = new PublicKey(d.mint);
        const bc = new PublicKey(d.bc);
        const target = new PublicKey(d.pos6);

        const seeds = prefix
          ? [Buffer.from(prefix), bc.toBuffer()]
          : [bc.toBuffer()];
        const pda = tryPDA(prog, seeds);
        if (!pda || !pda.equals(target)) { allMatch6bc = false; break; }
      }
      if (allMatch6bc) console.log(`  MATCH pos6: PDA(${progName}, ["${prefix}", bc])`);

      // Try [prefix, mint, bc]
      let allMatch6mb = true;
      for (const d of TX_DATA) {
        if (!d.pos6) { allMatch6mb = false; break; }
        const mint = new PublicKey(d.mint);
        const bc = new PublicKey(d.bc);
        const target = new PublicKey(d.pos6);

        const seeds = prefix
          ? [Buffer.from(prefix), mint.toBuffer(), bc.toBuffer()]
          : [mint.toBuffer(), bc.toBuffer()];
        const pda = tryPDA(prog, seeds);
        if (!pda || !pda.equals(target)) { allMatch6mb = false; break; }
      }
      if (allMatch6mb) console.log(`  MATCH pos6: PDA(${progName}, ["${prefix}", mint, bc])`);
    }
  }

  // Test pos[7] derivation
  console.log("\n=== Pos[7] Derivation Tests ===");
  const pos7Data = TX_DATA.filter(d => d.pos7);
  if (pos7Data.length > 0) {
    for (const { name: progName, id: prog } of programs) {
      for (const prefix of seedPrefixes) {
        let allMatch7 = true;
        for (const d of pos7Data) {
          const mint = new PublicKey(d.mint);
          const bc = new PublicKey(d.bc);
          const target = new PublicKey(d.pos7);

          const seeds = prefix
            ? [Buffer.from(prefix), mint.toBuffer()]
            : [mint.toBuffer()];
          const pda = tryPDA(prog, seeds);
          if (!pda || !pda.equals(target)) { allMatch7 = false; break; }
        }
        if (allMatch7) console.log(`  MATCH pos7: PDA(${progName}, ["${prefix}", mint])`);

        let allMatch7bc = true;
        for (const d of pos7Data) {
          const bc = new PublicKey(d.bc);
          const target = new PublicKey(d.pos7);

          const seeds = prefix
            ? [Buffer.from(prefix), bc.toBuffer()]
            : [bc.toBuffer()];
          const pda = tryPDA(prog, seeds);
          if (!pda || !pda.equals(target)) { allMatch7bc = false; break; }
        }
        if (allMatch7bc) console.log(`  MATCH pos7: PDA(${progName}, ["${prefix}", bc])`);
      }
    }
  }

  // Also test flashPda derivation with fee address
  console.log("\n=== flashPda Derivation Tests (fee-based) ===");
  const flashPdaData = [
    { fee: "76sxKrPtgoJHDJvxwFHqb3cAXWfRHFLe3VpKcLCAHSEf", flashPda: "ECDrSz47nXihe5kyK4oWEePPsPi9qz6u5d6Fa2sDj3uM" },
    { fee: "DYVeNgXGLAhZdeLMMYnCw1nPnMxkBN7fJnNpHmizTrrF", flashPda: "BfFX9rUm8qTZiZjmeq9BktWVTNuG3YWMc5AvkrCKJike" },
    { fee: "H2cDR3EkJjtTKDQKk8SJS48du9mhsdzQhy8xJx5UMqQK", flashPda: "3PvqoztjnRxaAiFmLuEfqZkU4GSbjUareks8S2xCZaTa" },
  ];

  for (const { name: progName, id: prog } of programs) {
    for (const prefix of seedPrefixes) {
      let allMatch = true;
      for (const { fee, flashPda } of flashPdaData) {
        const feeKey = new PublicKey(fee);
        const target = new PublicKey(flashPda);
        const seeds = prefix
          ? [Buffer.from(prefix), feeKey.toBuffer()]
          : [feeKey.toBuffer()];
        const pda = tryPDA(prog, seeds);
        if (!pda || !pda.equals(target)) { allMatch = false; break; }
      }
      if (allMatch) console.log(`  MATCH flashPda: PDA(${progName}, ["${prefix}", fee])`);
    }
  }

  console.log("\nDone.");
}

main().catch(console.error);
