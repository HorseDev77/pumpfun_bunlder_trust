/**
 * Identify the unknown accounts in a FLASH Pump bonding curve buy tx.
 */
import "dotenv/config";
import { connection } from "../config.js";
import { PublicKey } from "@solana/web3.js";

const PUMP_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const FLASH_PROGRAM_ID = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");

const unknowns = [
  "DnUFRR7UDoicAASmMJH28VrnnRU1a2SRH2H3s39V3J4d",
  "FFnhXeeCmXkHfTXv2ghrugEjPyB5xtbMk5JaUVWuV19o",
  "Ce6TQqeHC9p8KetsN6JsjHK7UTZk7nasjjnr7XxXp9F1",
  "8Wf5TiAheLUqBrKXeYg2JtAFFMWtKdG2BSFgqUcPVwTt",
  "GFrWUMTVGfk6L1KU2ngVPB9pFbn1hP5okyiTgg3H5ni6",
  "5vPNE6VFyXmCmzmWotdxmRk57LEWiXxuAfZL3hKbi2LH",
  "Gz9VPiSLQYbvKyb3jZPjNfyA6n4T4qVFUuAukgL964nL",
  "AK9eCvAmL1QtnYDjENdpSFpNcw68TBheWgC6L5BnJHvc",
  "8ZpNGtYpcpZrP7varb38kwYAmHPJxzGpjAL5Fi95VeD4",
  "86Vh4XGLW2b6nvWbRyDs4ScgMXbuvRCHT7WbUT3RFxKG",
  "846ah7iBSu9ApuCyEhA5xpnjHHX7d4QJKetWLbwzmJZ8",
  "4FobGn5ZWYquoJkxMzh2VUAWvV36xMgxQ3M7uG1pGGhd",
  "QA4gE4GjZW7PvE4MtsUQ2LpUsLFhEUBxQz8e7vY92zQ",
  "ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw",
];

async function main() {
  // Check known PDAs
  const pumpGlobalPda = PublicKey.findProgramAddressSync(
    [Buffer.from("global")], PUMP_PROGRAM_ID
  )[0];
  console.log("Pump Global PDA:", pumpGlobalPda.toBase58());

  const eventAuth = PublicKey.findProgramAddressSync(
    [Buffer.from("__event_authority")], PUMP_PROGRAM_ID
  )[0];
  console.log("Event Authority PDA:", eventAuth.toBase58());

  const PUMP_FEE_PROGRAM_ID = new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
  const feeConfig = PublicKey.findProgramAddressSync(
    [Buffer.from("fee_config"), PUMP_PROGRAM_ID.toBuffer()], PUMP_FEE_PROGRAM_ID
  )[0];
  console.log("Pump Fee Config PDA:", feeConfig.toBase58());

  const globalVolAccum = PublicKey.findProgramAddressSync(
    [Buffer.from("global_volume_accumulator")], PUMP_PROGRAM_ID
  )[0];
  console.log("Global Volume Accum PDA:", globalVolAccum.toBase58());

  // Check FLASH PDAs  
  const flashAuth = PublicKey.findProgramAddressSync(
    [Buffer.from("authority")], FLASH_PROGRAM_ID
  );
  console.log("FLASH authority PDA:", flashAuth[0].toBase58(), "bump:", flashAuth[1]);

  const flashConfig = PublicKey.findProgramAddressSync(
    [Buffer.from("config")], FLASH_PROGRAM_ID
  );
  console.log("FLASH config PDA:", flashConfig[0].toBase58(), "bump:", flashConfig[1]);

  const flashState = PublicKey.findProgramAddressSync(
    [Buffer.from("state")], FLASH_PROGRAM_ID
  );
  console.log("FLASH state PDA:", flashState[0].toBase58(), "bump:", flashState[1]);

  const flashGlobal = PublicKey.findProgramAddressSync(
    [Buffer.from("global")], FLASH_PROGRAM_ID
  );
  console.log("FLASH global PDA:", flashGlobal[0].toBase58(), "bump:", flashGlobal[1]);

  const flashFee = PublicKey.findProgramAddressSync(
    [Buffer.from("fee")], FLASH_PROGRAM_ID
  );
  console.log("FLASH fee PDA:", flashFee[0].toBase58(), "bump:", flashFee[1]);

  const flashVault = PublicKey.findProgramAddressSync(
    [Buffer.from("vault")], FLASH_PROGRAM_ID
  );
  console.log("FLASH vault PDA:", flashVault[0].toBase58(), "bump:", flashVault[1]);

  // Check mint-derived PDAs for the known mint FqLry3jZ9dL7dCR8NhxM9hoqrX4zxMbZp4ohfugXpump  
  const mint = new PublicKey("FqLry3jZ9dL7dCR8NhxM9hoqrX4zxMbZp4ohfugXpump");
  
  const bcPda = PublicKey.findProgramAddressSync(
    [Buffer.from("bonding-curve"), mint.toBuffer()], PUMP_PROGRAM_ID
  )[0];
  console.log("\nMint:", mint.toBase58());
  console.log("Bonding curve PDA:", bcPda.toBase58());
  
  const bcV2 = PublicKey.findProgramAddressSync(
    [Buffer.from("bonding-curve-v2"), mint.toBuffer()], PUMP_PROGRAM_ID
  )[0];
  console.log("Bonding curve v2 PDA:", bcV2.toBase58());

  // Fetch account info for unknowns
  console.log("\n=== Account Info for Unknown Addresses ===");
  for (const addr of unknowns) {
    const pk = new PublicKey(addr);
    try {
      const info = await connection.getAccountInfo(pk);
      if (info) {
        console.log(`\n${addr}:`);
        console.log(`  Owner: ${info.owner.toBase58()}`);
        console.log(`  Lamports: ${info.lamports}`);
        console.log(`  Data length: ${info.data.length}`);
        console.log(`  Executable: ${info.executable}`);
      } else {
        console.log(`\n${addr}: NOT FOUND`);
      }
    } catch (e: any) {
      console.log(`\n${addr}: Error: ${e.message}`);
    }
  }
}

main().catch(console.error);
