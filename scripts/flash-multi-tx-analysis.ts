/**
 * Fetch multiple FLASH buy transactions to find PDA derivation patterns.
 * Extracts payer, mint, fee address, FLASH PDA, VAULT PDA from each.
 */
import "dotenv/config";
import { Connection, PublicKey, AddressLookupTableAccount } from "@solana/web3.js";

const RPC = process.env.RPC_ENDPOINT!;
const conn = new Connection(RPC, "confirmed");
const FLASH = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");
const VAULT = new PublicKey("VAULTkV5rgY9WqZtvaMHvctrKMwQw8bCfSJF4nga2D4");

async function main() {
  console.log("Fetching recent FLASH signatures...");
  const sigs = await conn.getSignaturesForAddress(FLASH, { limit: 100 });

  const results: {
    sig: string;
    format: number;
    payer: string;
    pos1: string;
    fee: string;
    mint: string;
    bondingCurve: string;
    flashPda: string;
    vaultPda: string;
    userFeeState?: string;
  }[] = [];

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
      if (ix.accountKeyIndexes.length < 28) continue;

      const accs = ix.accountKeyIndexes.map((idx: number) => keys.get(idx)!);
      const count = accs.length;

      if (count === 29) {
        results.push({
          sig: sig.signature.slice(0, 16),
          format: 29,
          payer: accs[0].toBase58(),
          pos1: accs[1].toBase58(),
          fee: accs[2].toBase58(),
          mint: accs[10].toBase58(),
          bondingCurve: accs[11].toBase58(),
          flashPda: accs[24].toBase58(),
          vaultPda: accs[25].toBase58(),
          userFeeState: accs[6].toBase58(),
        });
      } else if (count === 31) {
        results.push({
          sig: sig.signature.slice(0, 16),
          format: 31,
          payer: accs[0].toBase58(),
          pos1: accs[1].toBase58(),
          fee: accs[2].toBase58(),
          mint: accs[10].toBase58(),
          bondingCurve: accs[11].toBase58(),
          flashPda: accs[26].toBase58(),
          vaultPda: accs[27].toBase58(),
          userFeeState: accs[6].toBase58(),
        });
      }

      break;
    }

    if (results.length >= 10) break;
  }

  console.log(`\nFound ${results.length} FLASH buy transactions:\n`);

  for (const r of results) {
    console.log(`--- ${r.sig} (${r.format}-account) ---`);
    console.log(`  payer:       ${r.payer}`);
    console.log(`  pos1:        ${r.pos1}`);
    console.log(`  fee:         ${r.fee}`);
    console.log(`  mint:        ${r.mint}`);
    console.log(`  bondingCrv:  ${r.bondingCurve}`);
    console.log(`  flashPda:    ${r.flashPda}`);
    console.log(`  vaultPda:    ${r.vaultPda}`);
    if (r.userFeeState) console.log(`  userFeeState: ${r.userFeeState}`);
  }

  // Find patterns
  console.log("\n=== Pattern Analysis ===");

  // Check if same payer → same flash PDA
  const payerToPda = new Map<string, Set<string>>();
  const mintToPda = new Map<string, Set<string>>();
  const feeToPda = new Map<string, Set<string>>();

  for (const r of results) {
    if (!payerToPda.has(r.payer)) payerToPda.set(r.payer, new Set());
    payerToPda.get(r.payer)!.add(r.flashPda);

    if (!mintToPda.has(r.mint)) mintToPda.set(r.mint, new Set());
    mintToPda.get(r.mint)!.add(r.flashPda);

    if (!feeToPda.has(r.fee)) feeToPda.set(r.fee, new Set());
    feeToPda.get(r.fee)!.add(r.flashPda);
  }

  console.log("\nPayer → flashPda mapping:");
  for (const [payer, pdas] of payerToPda) {
    console.log(`  ${payer.slice(0,12)} → ${[...pdas].map(p => p.slice(0,12)).join(", ")} (${pdas.size} unique)`);
  }

  console.log("\nMint → flashPda mapping:");
  for (const [mint, pdas] of mintToPda) {
    console.log(`  ${mint.slice(0,12)} → ${[...pdas].map(p => p.slice(0,12)).join(", ")} (${pdas.size} unique)`);
  }

  console.log("\nFee → flashPda mapping:");
  for (const [fee, pdas] of feeToPda) {
    console.log(`  ${fee.slice(0,12)} → ${[...pdas].map(p => p.slice(0,12)).join(", ")} (${pdas.size} unique)`);
  }

  // Now try PDA derivations with collected data
  console.log("\n=== PDA Derivation Tests ===");
  
  const seedPrefixes = [
    "", "user", "state", "account", "cashback", "rebate", "fee",
    "referral", "ref", "vault", "flash_user", "user_state", "swap",
    "trade", "order", "config", "discount", "tier",
  ];

  for (const r of results) {
    const payer = new PublicKey(r.payer);
    const pos1 = new PublicKey(r.pos1);
    const fee = new PublicKey(r.fee);
    const mint = new PublicKey(r.mint);
    const target = new PublicKey(r.flashPda);
    const vaultTarget = new PublicKey(r.vaultPda);

    for (const prefix of seedPrefixes) {
      const seedCombos: [string, (Buffer | Uint8Array)[]][] = [
        [`[${prefix},payer,mint]`, prefix ? [Buffer.from(prefix), payer.toBuffer(), mint.toBuffer()] : [payer.toBuffer(), mint.toBuffer()]],
        [`[${prefix},pos1,mint]`, prefix ? [Buffer.from(prefix), pos1.toBuffer(), mint.toBuffer()] : [pos1.toBuffer(), mint.toBuffer()]],
        [`[${prefix},fee,mint]`, prefix ? [Buffer.from(prefix), fee.toBuffer(), mint.toBuffer()] : [fee.toBuffer(), mint.toBuffer()]],
        [`[${prefix},payer,fee]`, prefix ? [Buffer.from(prefix), payer.toBuffer(), fee.toBuffer()] : [payer.toBuffer(), fee.toBuffer()]],
        [`[${prefix},mint,payer]`, prefix ? [Buffer.from(prefix), mint.toBuffer(), payer.toBuffer()] : [mint.toBuffer(), payer.toBuffer()]],
        [`[${prefix},pos1]`, prefix ? [Buffer.from(prefix), pos1.toBuffer()] : [pos1.toBuffer()]],
        [`[${prefix},mint]`, prefix ? [Buffer.from(prefix), mint.toBuffer()] : [mint.toBuffer()]],
      ];

      for (const [label, seeds] of seedCombos) {
        try {
          const [pda] = PublicKey.findProgramAddressSync(seeds, FLASH);
          if (pda.equals(target)) {
            console.log(`FLASH PDA MATCH: PDA(FLASH, ${label}) for tx ${r.sig}`);
          }
        } catch {}
        try {
          const [pda] = PublicKey.findProgramAddressSync(seeds, VAULT);
          if (pda.equals(vaultTarget)) {
            console.log(`VAULT PDA MATCH: PDA(VAULT, ${label}) for tx ${r.sig}`);
          }
        } catch {}
      }
    }

    // Also try with userFeeState
    if (r.userFeeState) {
      const ufs = new PublicKey(r.userFeeState);
      for (const prefix of seedPrefixes) {
        const seedCombos: [string, (Buffer | Uint8Array)[]][] = [
          [`[${prefix},payer,fee]`, prefix ? [Buffer.from(prefix), payer.toBuffer(), fee.toBuffer()] : [payer.toBuffer(), fee.toBuffer()]],
          [`[${prefix},fee,payer]`, prefix ? [Buffer.from(prefix), fee.toBuffer(), payer.toBuffer()] : [fee.toBuffer(), payer.toBuffer()]],
          [`[${prefix},payer]`, prefix ? [Buffer.from(prefix), payer.toBuffer()] : [payer.toBuffer()]],
          [`[${prefix},pos1]`, prefix ? [Buffer.from(prefix), pos1.toBuffer()] : [pos1.toBuffer()]],
        ];
        for (const [label, seeds] of seedCombos) {
          try {
            const [pda] = PublicKey.findProgramAddressSync(seeds, FLASH);
            if (pda.equals(ufs)) {
              console.log(`userFeeState MATCH: PDA(FLASH, ${label}) for tx ${r.sig}`);
            }
          } catch {}
        }
      }
    }
  }

  console.log("\nDone.");
}

main().catch(console.error);
