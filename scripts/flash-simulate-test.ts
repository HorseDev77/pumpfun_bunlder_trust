/**
 * Build a FLASH 31-account buy instruction and simulate to find errors.
 * Tests different values for pos[6] and pos[7] to find what works.
 */
import "dotenv/config";
import {
  PublicKey,
  Keypair,
  ComputeBudgetProgram,
  VersionedTransaction,
  TransactionMessage,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { connection } from "../config.js";
import { MINT_ADDRESS, buyerKeypairs } from "../settings.js";
import { fetchBondingCurveStateForBuy } from "../utils/pumpSwap.js";

const PUMP_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const PUMP_FEE_PROGRAM_ID = new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
const FLASH_PROGRAM_ID = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");
const GZ9V_ROUTER = new PublicKey("Gz9VPiSLQYbvKyb3jZPjNfyA6n4T4qVFUuAukgL964nL");

function pumpPda(seeds: (Buffer | Uint8Array)[]): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, PUMP_PROGRAM_ID)[0];
}
function pumpFeePda(seeds: (Buffer | Uint8Array)[]): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, PUMP_FEE_PROGRAM_ID)[0];
}

const GLOBAL_PDA = new PublicKey("4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf");
const GLOBAL_VOLUME_ACCUMULATOR_PDA = pumpPda([Buffer.from("global_volume_accumulator")]);
const PUMP_FEE_CONFIG_PDA = pumpFeePda([Buffer.from("fee_config"), PUMP_PROGRAM_ID.toBuffer()]);
const PUMP_EVENT_AUTHORITY_PDA = PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], PUMP_PROGRAM_ID)[0];

const AXIOM_5VPN = new PublicKey("5vPNE6VFyXmCmzmWotdxmRk57LEWiXxuAfZL3hKbi2LH");

const AXIOM_FEE_ADDRESSES = [
  "4FobGn5ZWYquoJkxMzh2VUAWvV36xMgxQ3M7uG1pGGhd",
  "86Vh4XGLW2b6nvWbRyDs4ScgMXbuvRCHT7WbUT3RFxKG",
  "846ah7iBSu9ApuCyEhA5xpnjHHX7d4QJKetWLbwzmJZ8",
  "DKyUs1xXMDy8Z11zNsLnUg3dy9HZf6hYZidB6WodcaGy",
].map(s => new PublicKey(s));

const PumpFeeRecipients = [
  "62qc2CNXwrYqQScmEdiZFFAnJR262PxWEuNQtxfafNgV",
  "CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbicfhtW4xC9iM",
].map(s => new PublicKey(s));

function bondingCurveV2Pda(mint: PublicKey): PublicKey {
  return pumpPda([Buffer.from("bonding-curve-v2"), mint.toBuffer()]);
}

function creatorVaultPda(creator: PublicKey): PublicKey {
  return pumpPda([Buffer.from("creator-vault"), creator.toBuffer()]);
}

function userVolumeAccumulatorPda(user: PublicKey): PublicKey {
  return pumpPda([Buffer.from("user_volume_accumulator"), user.toBuffer()]);
}

async function buildFlash31(
  buyer: Keypair,
  mint: PublicKey,
  pos6Value: PublicKey,
  pos7Value: PublicKey,
  buyAmountLamports: bigint,
  tokenOut: bigint,
  creatorVault: PublicKey,
  slippageBps: number,
): Promise<TransactionInstruction> {
  const bondingCurveAddress = pumpPda([Buffer.from("bonding-curve"), mint.toBuffer()]);
  const tokenProgram = TOKEN_2022_PROGRAM_ID;
  const bondingCurveAta = getAssociatedTokenAddressSync(mint, bondingCurveAddress, true, tokenProgram, ASSOCIATED_TOKEN_PROGRAM_ID);
  const userAta = getAssociatedTokenAddressSync(mint, buyer.publicKey, true, tokenProgram, ASSOCIATED_TOKEN_PROGRAM_ID);
  const bondingCurveV2 = bondingCurveV2Pda(mint);
  const userVolAcc = userVolumeAccumulatorPda(buyer.publicKey);
  const feeRecipient = PumpFeeRecipients[0];
  const axiomFee = AXIOM_FEE_ADDRESSES[0];

  // Build FLASH 31-account instruction data
  const buffer = Buffer.alloc(22);
  buffer[0] = 0; // discriminator: buy
  buffer.writeBigUInt64LE(buyAmountLamports, 1);
  buffer.writeBigUInt64LE(tokenOut, 9);
  buffer[17] = 0; // ATA flag (0 = ATA exists, 1 = create ATA)
  buffer[18] = 1; // hops
  buffer[19] = 27; // remaining accounts = 31 - 4
  buffer[20] = 0x32; // route param 1 = 50
  buffer[21] = 0x3c; // route param 2 = 60

  return new TransactionInstruction({
    programId: FLASH_PROGRAM_ID,
    keys: [
      { pubkey: buyer.publicKey, isSigner: true, isWritable: true },            // [0] payer
      { pubkey: buyer.publicKey, isSigner: false, isWritable: true },           // [1] payer (again)
      { pubkey: axiomFee, isSigner: false, isWritable: true },                  // [2] axiom fee
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },  // [3] system
      { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [4] FLASH
      { pubkey: GZ9V_ROUTER, isSigner: false, isWritable: false },              // [5] Gz9V router
      { pubkey: pos6Value, isSigner: false, isWritable: true },                 // [6] userFeeState
      { pubkey: pos7Value, isSigner: false, isWritable: true },                 // [7] creatorVaultFlash
      { pubkey: GLOBAL_PDA, isSigner: false, isWritable: false },               // [8] global
      { pubkey: feeRecipient, isSigner: false, isWritable: true },              // [9] fee recipient
      { pubkey: mint, isSigner: false, isWritable: false },                     // [10] mint
      { pubkey: bondingCurveAddress, isSigner: false, isWritable: true },       // [11] bonding curve
      { pubkey: bondingCurveAta, isSigner: false, isWritable: true },           // [12] bonding curve ATA
      { pubkey: userAta, isSigner: false, isWritable: true },                   // [13] user ATA
      { pubkey: buyer.publicKey, isSigner: false, isWritable: true },           // [14] payer (again)
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },  // [15] system
      { pubkey: tokenProgram, isSigner: false, isWritable: false },             // [16] token program
      { pubkey: creatorVault, isSigner: false, isWritable: true },              // [17] creator vault
      { pubkey: PUMP_EVENT_AUTHORITY_PDA, isSigner: false, isWritable: false }, // [18] event authority
      { pubkey: PUMP_PROGRAM_ID, isSigner: false, isWritable: false },          // [19] pump program
      { pubkey: GLOBAL_VOLUME_ACCUMULATOR_PDA, isSigner: false, isWritable: true }, // [20] global vol acc
      { pubkey: userVolAcc, isSigner: false, isWritable: true },                // [21] user vol acc
      { pubkey: PUMP_FEE_CONFIG_PDA, isSigner: false, isWritable: true },       // [22] pump fee config
      { pubkey: PUMP_FEE_PROGRAM_ID, isSigner: false, isWritable: false },      // [23] pump fee program
      { pubkey: bondingCurveV2, isSigner: false, isWritable: false },           // [24] bonding curve v2
      { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [25] FLASH marker
      { pubkey: AXIOM_5VPN, isSigner: false, isWritable: true },                // [26] flashPda (default)
      { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [27] vaultPda (padding)
      { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [28] padding
      { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [29] padding
      { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [30] padding
    ],
    data: buffer,
  });
}

async function main() {
  const mint = new PublicKey(MINT_ADDRESS);
  const buyer = buyerKeypairs[1] ?? buyerKeypairs[0];
  if (!buyer) { console.error("No buyer wallet"); process.exit(1); }

  console.log("Mint:", MINT_ADDRESS);
  console.log("Buyer:", buyer.publicKey.toBase58().slice(0, 12));

  const state = await fetchBondingCurveStateForBuy(mint, buyer.publicKey);
  if (state.bondingCurve.complete) {
    console.log("Bonding curve completed, pick a different mint.");
    process.exit(1);
  }

  const creator = state.bondingCurve.creator ?? state.bondingCurve.creator;
  const creatorVault = creatorVaultPda(creator);
  const buyAmount = BigInt(100_000); // 0.0001 SOL
  const tokenOut = BigInt(1_000);
  const slippageBps = 5000;

  const bal = await connection.getBalance(buyer.publicKey);
  console.log("Buyer balance:", bal, "lamports", (bal/1e9).toFixed(6), "SOL");

  // Test different pos6/pos7 combinations
  const dummyKey = Keypair.generate().publicKey;
  const pos6Candidates = [
    { label: "buyer pubkey", value: buyer.publicKey },
    { label: "fresh keypair", value: dummyKey },
    { label: "system program", value: SystemProgram.programId },
    { label: "mint", value: mint },
    { label: "creatorVault", value: creatorVault },
    { label: "FLASH", value: FLASH_PROGRAM_ID },
  ];

  const pos7Candidates = [
    { label: "creatorVault (pump)", value: creatorVault },
    { label: "fresh keypair", value: Keypair.generate().publicKey },
    { label: "buyer pubkey", value: buyer.publicKey },
  ];

  for (const p6 of pos6Candidates) {
    for (const p7 of pos7Candidates) {
      const label = `pos6=${p6.label}, pos7=${p7.label}`;
      try {
        const ix = await buildFlash31(buyer, mint, p6.value, p7.value, buyAmount, tokenOut, creatorVault, slippageBps);
        const { blockhash } = await connection.getLatestBlockhash("confirmed");
        const msg = new TransactionMessage({
          instructions: [
            ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
            ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 }),
            ix,
          ],
          payerKey: buyer.publicKey,
          recentBlockhash: blockhash,
        }).compileToV0Message();
        const vTx = new VersionedTransaction(msg);
        vTx.sign([buyer]);

        const sim = await connection.simulateTransaction(vTx, {
          sigVerify: false,
          commitment: "confirmed",
        });

        if (sim.value.err) {
          const cu = sim.value.unitsConsumed ?? 0;
          console.log(`FAIL [${label}]: ${JSON.stringify(sim.value.err)} (${cu} CU)`);
          if (sim.value.logs) {
            const relevant = sim.value.logs.filter(l => l.includes("failed") || l.includes("Error") || l.includes("custom program error"));
            if (relevant.length) console.log(`  logs: ${relevant.join(" | ")}`);
          }
        } else {
          console.log(`SUCCESS [${label}]: ${sim.value.unitsConsumed} CU`);
          if (sim.value.logs) {
            console.log(`  logs (last 5):`, sim.value.logs.slice(-5).join("\n    "));
          }
        }
      } catch (err: any) {
        console.log(`ERROR [${label}]: ${err.message?.slice(0, 100)}`);
      }
    }
  }

  console.log("\nDone.");
}

main().catch(console.error);
