/**
 * Try to identify the unknown mint-specific accounts in the FLASH buy instruction
 * by trying various PDA derivations.
 */
import "dotenv/config";
import { connection } from "../config.js";
import { PublicKey } from "@solana/web3.js";
import {
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  NATIVE_MINT_2022,
} from "@solana/spl-token";

const FLASH_PROGRAM_ID = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");
const PUMP_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");

const mint = new PublicKey("FqLry3jZ9dL7dCR8NhxM9hoqrX4zxMbZp4ohfugXpump");
const bondingCurve = new PublicKey("H72J6jHbhoetZcS7fB38S46NSFmNT7uWtJNev8P4KV1s");

const target6 = "DnUFRR7UDoicAASmMJH28VrnnRU1a2SRH2H3s39V3J4d";
const target7 = "FFnhXeeCmXkHfTXv2ghrugEjPyB5xtbMk5JaUVWuV19o";

const payer30 = new PublicKey("CD6Q6Wd8uyGDwqCWdbq8LMRQQ16N33UGKGjGq9aqE3p9");
const userAta30 = new PublicKey("FFfh4mZGqU1d65dAS8B4p6vACk1iR5ygpDPgokHYvmvV");

function check(label: string, pubkey: PublicKey) {
  const bs58 = pubkey.toBase58();
  if (bs58 === target6) console.log(`*** MATCH position 6: ${label}`);
  if (bs58 === target7) console.log(`*** MATCH position 7: ${label}`);
}

async function main() {
  console.log("Target position 6:", target6);
  console.log("Target position 7:", target7);
  console.log();

  // WSOL ATAs
  const wsolAtaBC = getAssociatedTokenAddressSync(NATIVE_MINT, bondingCurve, true, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
  check("WSOL ATA of bondingCurve (TokenKeg)", wsolAtaBC);

  const wsolAta2022BC = getAssociatedTokenAddressSync(NATIVE_MINT_2022, bondingCurve, true, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
  check("WSOL ATA of bondingCurve (Token2022)", wsolAta2022BC);

  const wsolAtaPayer = getAssociatedTokenAddressSync(NATIVE_MINT, payer30, true, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
  check("WSOL ATA of payer (TokenKeg)", wsolAtaPayer);

  // Token ATAs for payer  
  const tokenAtaPayer = getAssociatedTokenAddressSync(mint, payer30, true, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
  check("Token ATA of payer (Token2022)", tokenAtaPayer);
  console.log("Token ATA of payer:", tokenAtaPayer.toBase58(), "vs userAta30:", userAta30.toBase58());

  // FLASH PDAs with mint seed
  const seeds1 = [Buffer.from("swap"), mint.toBuffer()];
  const seeds2 = [Buffer.from("pool"), mint.toBuffer()];
  const seeds3 = [Buffer.from("vault"), mint.toBuffer()];
  const seeds4 = [Buffer.from("order"), mint.toBuffer()];
  const seeds5 = [mint.toBuffer()];
  const seeds6 = [Buffer.from("route"), mint.toBuffer()];
  const seeds7 = [Buffer.from("buy"), mint.toBuffer()];
  const seeds8 = [Buffer.from("token"), mint.toBuffer()];
  const seeds9 = [Buffer.from("sol"), mint.toBuffer()];
  const seeds10 = [bondingCurve.toBuffer()];
  const seeds11 = [Buffer.from("wsol"), bondingCurve.toBuffer()];
  const seeds12 = [Buffer.from("authority"), mint.toBuffer()];
  const seeds13 = [Buffer.from("state"), mint.toBuffer()];
  const seeds14 = [Buffer.from("escrow"), mint.toBuffer()];
  const seeds15 = [Buffer.from("bonding-curve"), mint.toBuffer()];

  const allSeeds = [seeds1, seeds2, seeds3, seeds4, seeds5, seeds6, seeds7, seeds8, seeds9, seeds10, seeds11, seeds12, seeds13, seeds14, seeds15];
  const labels = ["swap+mint", "pool+mint", "vault+mint", "order+mint", "mint-only", "route+mint", "buy+mint", "token+mint", "sol+mint", "BC-only", "wsol+BC", "authority+mint", "state+mint", "escrow+mint", "bonding-curve+mint"];

  for (const prog of [FLASH_PROGRAM_ID, PUMP_PROGRAM_ID]) {
    const progLabel = prog.equals(FLASH_PROGRAM_ID) ? "FLASH" : "PUMP";
    for (let i = 0; i < allSeeds.length; i++) {
      try {
        const [pda] = PublicKey.findProgramAddressSync(allSeeds[i], prog);
        check(`PDA(${progLabel}, ${labels[i]}) = ${pda.toBase58()}`, pda);
      } catch (e) {}
    }
  }

  // Also try FLASH PDAs with bondingCurve + mint
  for (const prefix of ["", "swap", "pool", "vault", "route", "token", "sol"]) {
    try {
      const s = prefix ? [Buffer.from(prefix), bondingCurve.toBuffer(), mint.toBuffer()] : [bondingCurve.toBuffer(), mint.toBuffer()];
      const [pda] = PublicKey.findProgramAddressSync(s, FLASH_PROGRAM_ID);
      check(`PDA(FLASH, [${prefix}+BC+mint]) = ${pda.toBase58()}`, pda);
    } catch (e) {}
    try {
      const s = prefix ? [Buffer.from(prefix), mint.toBuffer(), bondingCurve.toBuffer()] : [mint.toBuffer(), bondingCurve.toBuffer()];
      const [pda] = PublicKey.findProgramAddressSync(s, FLASH_PROGRAM_ID);
      check(`PDA(FLASH, [${prefix}+mint+BC]) = ${pda.toBase58()}`, pda);
    } catch (e) {}
  }

  // Check FLASH + payer PDAs
  for (const prefix of ["user", "escrow", "wsol", "order", "state", ""]) {
    try {
      const s = prefix ? [Buffer.from(prefix), payer30.toBuffer()] : [payer30.toBuffer()];
      const [pda] = PublicKey.findProgramAddressSync(s, FLASH_PROGRAM_ID);
      check(`PDA(FLASH, [${prefix}+payer]) = ${pda.toBase58()}`, pda);
    } catch (e) {}
  }

  // Also try with NATIVE_MINT (WSOL mint) for FLASH PDAs
  for (const prefix of ["vault", "token", "sol", "wsol", "escrow", ""]) {
    try {
      const s = prefix ? [Buffer.from(prefix), NATIVE_MINT.toBuffer()] : [NATIVE_MINT.toBuffer()];
      const [pda] = PublicKey.findProgramAddressSync(s, FLASH_PROGRAM_ID);
      check(`PDA(FLASH, [${prefix}+WSOL_MINT]) = ${pda.toBase58()}`, pda);
    } catch (e) {}
  }

  // Check 5vPN (known FLASH-owned account) derivation
  const flashStateAccount = new PublicKey("5vPNE6VFyXmCmzmWotdxmRk57LEWiXxuAfZL3hKbi2LH");
  for (const prefix of ["authority", "state", "global", "config", "fee", "vault", "signer", "program_signer", ""]) {
    try {
      const s = prefix ? [Buffer.from(prefix)] : [];
      const [pda] = PublicKey.findProgramAddressSync(s, FLASH_PROGRAM_ID);
      if (pda.equals(flashStateAccount)) {
        console.log(`*** 5vPN matches: PDA(FLASH, ["${prefix}"])`);
      }
    } catch (e) {}
  }
  
  // Empty seed
  try {
    const [pda] = PublicKey.findProgramAddressSync([], FLASH_PROGRAM_ID);
    if (pda.equals(flashStateAccount)) console.log("*** 5vPN matches: PDA(FLASH, [])");
    check(`PDA(FLASH, []) = ${pda.toBase58()}`, pda);
  } catch (e) {}

  console.log("\nDone.");
}

main().catch(console.error);
