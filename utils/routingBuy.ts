/**
 * Routing buy: Axiom, Trojan, Photon. PDAs derived locally to avoid ESM export issues.
 */
import { createHash } from "crypto";
import {
  PublicKey,
  Keypair,
  TransactionInstruction,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddressSync,
  createInitializeAccountInstruction,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
} from "@solana/spl-token";
import { encode } from "@coral-xyz/anchor/dist/cjs/utils/bytes/utf8.js";
import { Buffer } from "buffer";

const PUMP_PROGRAM_ID = new PublicKey(
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"
);
const PUMP_FEE_PROGRAM_ID = new PublicKey(
  "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ"
);

function pumpPda(seeds: (Buffer | Uint8Array)[]): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, PUMP_PROGRAM_ID)[0];
}

function pumpFeePda(seeds: (Buffer | Uint8Array)[]): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, PUMP_FEE_PROGRAM_ID)[0];
}

const GLOBAL_VOLUME_ACCUMULATOR_PDA = pumpPda([
  Buffer.from("global_volume_accumulator"),
]);
const PUMP_FEE_CONFIG_PDA = pumpFeePda([
  Buffer.from("fee_config"),
  PUMP_PROGRAM_ID.toBuffer(),
]);
const PUMP_EVENT_AUTHORITY_PDA = PublicKey.findProgramAddressSync(
  [Buffer.from("__event_authority")],
  PUMP_PROGRAM_ID
)[0];

function bondingCurvePda(mint: PublicKey): PublicKey {
  return pumpPda([Buffer.from("bonding-curve"), mint.toBuffer()]);
}

function creatorVaultPda(creator: PublicKey): PublicKey {
  return pumpPda([Buffer.from("creator-vault"), creator.toBuffer()]);
}

function userVolumeAccumulatorPda(user: PublicKey): PublicKey {
  return pumpPda([Buffer.from("user_volume_accumulator"), user.toBuffer()]);
}

function bondingCurveV2Pda(mint: PublicKey): PublicKey {
  return pumpPda([Buffer.from("bonding-curve-v2"), mint.toBuffer()]);
}

function bloomBondingCurvePda(mint: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [encode("bonding-curve"), mint.toBuffer()],
    PUMP_PROGRAM_ID
  );
  return pda;
}

const FLASH_PROGRAM_ID = new PublicKey(
  "FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9"
);
const GZ9V_ROUTER = new PublicKey(
  "Gz9VPiSLQYbvKyb3jZPjNfyA6n4T4qVFUuAukgL964nL"
);
const AXIOM_STATE_ACCOUNT = new PublicKey(
  "5vPNE6VFyXmCmzmWotdxmRk57LEWiXxuAfZL3hKbi2LH"
);
const AXIOM_FEE_ADDRESSES = [
  "4FobGn5ZWYquoJkxMzh2VUAWvV36xMgxQ3M7uG1pGGhd",
  "86Vh4XGLW2b6nvWbRyDs4ScgMXbuvRCHT7WbUT3RFxKG",
  "846ah7iBSu9ApuCyEhA5xpnjHHX7d4QJKetWLbwzmJZ8",
  "DKyUs1xXMDy8Z11zNsLnUg3dy9HZf6hYZidB6WodcaGy",
].map((s) => new PublicKey(s));
const GLOBAL_PDA = new PublicKey(
  "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf"
);

const PumpFeeRecipients = [
  "7VtfL8fvgNfhz17qKRMjzQEXgbdpnHHHQRh54R9jP2RJ",
  "7hTckgnGnLQR6sdH7YkqFTAA7VwTfYFaZ6EhEsU3saCX",
  "9rPYyANsfQZw3DnDmKE3YCQF5E8oD89UXoHn9JFEhJUz",
  "AVmoTthdrX6tKt4nDjco2D775W2YK3sDhxPcMmzUAmTY",
  "CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbicfhtW4xC9iM",
  "FWsW1xNtWscwNmKv6wVsU1iTzRN6wmmk3MjxRP5tT7hz",
  "G5UZAVbAf46s7cKWoyKu8kYTip9DGTpbLZ2qa9Aq69dP",
  "62qc2CNXwrYqQScmEdiZFFAnJR262PxWEuNQtxfafNgV",
].map((s) => new PublicKey(s));

const TROJAN_PROGRAM_ID = new PublicKey(
  "troY36YiPGqMyAYCNbEqYCdN2tb91Zf7bHcQt7KUi61"
);
const TROJAN_FEE_RECIPIENT = new PublicKey(
  "9yMwSPk9mrXSN7yDHUuZurAh1sjbJsfpUqjZ7SvVtdco"
);

const PHOTON_PROGRAM_ID = new PublicKey(
  "BSfD6SHZigAfDWSjzD5Q41jw8LmKwtmjskPH9XW1mrRW"
);
const PHOTON_FEE_VAULT = new PublicKey(
  "AVUCZyuT35YSuj4RH7fwiyPu82Djn2Hfg7y2ND2XcnZH"
);
const BLOOM_PROGRAM_ID = new PublicKey(
  "b1oomGGqPKGD6errbyfbVMBuzSC8WtAAYo8MwNafWW1"
);
const BLOOM_FEE_RECEIPMENT = new PublicKey(
  "7HeD6sLLqAnKVRuSfc1Ko3BSPMNKWgGTiWLKXJF31vKM"
);
const BLOOM_GLOBAL_VOLUME_ACCUMULATOR = new PublicKey(
  "Hq2wp8uJ9jCPsYgNHex8RtqdvMPfVGoYwjvF1ATiwn2Y"
);
const BLOOM_FEE_PROGRAM_ID = new PublicKey(
  "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ"
);
const BLOOM_PUMP_FUN_FEE_RECIPIENT = new PublicKey(
  "CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbicfhtW4xC9iM"
);
const BLOOM_EVENT_AUTHORITY = new PublicKey(
  "Ce6TQqeHC9p8KetsN6JsjHK7UTZk7nasjjnr7XxXp9F1"
);
const BLOOM_PUMPFUN_GLOBAL = new PublicKey(
  "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf"
);
const BLOOM_ZERO_SLOT_FEE_ADDRESS = new PublicKey(
  "3Rz8uD83QsU8wKvZbgWAPvCNDU6Fy8TSZTMcPm3RB6zt"
);
const BLOOM_FEE_CONFIG_SEED1 = Buffer.from("fee_config");
const BLOOM_FEE_CONFIG_SEED2 = Buffer.from([
  1, 86, 224, 246, 147, 102, 90, 207, 68, 219, 21, 104, 191, 23, 91, 170, 81,
  137, 203, 151, 245, 210, 255, 59, 101, 93, 43, 182, 253, 109, 24, 176,
]);
const [BLOOM_FEE_CONFIG_PDA] = PublicKey.findProgramAddressSync(
  [BLOOM_FEE_CONFIG_SEED1, BLOOM_FEE_CONFIG_SEED2],
  BLOOM_FEE_PROGRAM_ID
);

const TOKEN_ACCOUNT_SIZE = 165;
const TOKEN_ACCOUNT_RENT = 2_039_280;

function deriveWithSeed(base: PublicKey, seed: string, owner: PublicKey): PublicKey {
  const hash = createHash("sha256")
    .update(base.toBuffer())
    .update(Buffer.from(seed))
    .update(owner.toBuffer())
    .digest();
  return new PublicKey(hash);
}

function randomSeed(len = 8): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let r = "";
  for (let i = 0; i < len; i++) r += chars[Math.floor(Math.random() * chars.length)];
  return r;
}

export type RoutingParams = {
  tokenMint: PublicKey;
  bondingCurveAddress: PublicKey;
  creatorVault: PublicKey;
  associatedBondingCurve: PublicKey;
  userAta: PublicKey;
  payer: Keypair;
  buyAmountLamports: bigint;
  estimatedSolCost: bigint;
  tokenOut: bigint;
  userVolumeAccumulator: PublicKey;
  isToken2022?: boolean;
  slippageBps: number;
};

/**
 * Build params for routing buy from mint, buyer, and bonding curve state.
 */
export function getRoutingParams(
  mint: PublicKey,
  buyer: Keypair,
  creator: PublicKey,
  buyAmountLamports: bigint,
  estimatedSolCost: bigint,
  tokenOut: bigint,
  slippageBps: number,
  isToken2022: boolean = true
): RoutingParams {
  const bondingCurveAddress = bondingCurvePda(mint);
  const creatorVault = creatorVaultPda(creator);
  const tokenProgram = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const associatedBondingCurve = getAssociatedTokenAddressSync(
    mint,
    bondingCurveAddress,
    true,
    tokenProgram,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  const userAta = getAssociatedTokenAddressSync(
    mint,
    buyer.publicKey,
    true,
    tokenProgram,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  const userVolumeAccumulator = userVolumeAccumulatorPda(buyer.publicKey);
  return {
    tokenMint: mint,
    bondingCurveAddress,
    creatorVault,
    associatedBondingCurve,
    userAta,
    payer: buyer,
    buyAmountLamports,
    estimatedSolCost,
    tokenOut,
    userVolumeAccumulator,
    isToken2022,
    slippageBps,
  };
}

/**
 * Axiom buy via FLASH program (31-account layout).
 *
 * FLASH routes the buy through Gz9V → Pump CPI. Positions [6] and [7]
 * are optional referral/tracking PDAs that accept any non-FLASH account.
 * Positions [26-30] are remaining accounts where FLASH program ID = padding.
 */
export function getAxiomInstruction(params: RoutingParams): TransactionInstruction[] {
  const {
    tokenMint,
    bondingCurveAddress,
    creatorVault,
    userAta,
    payer,
    estimatedSolCost,
    tokenOut,
    userVolumeAccumulator,
    isToken2022 = true,
    slippageBps,
  } = params;
  const tokenProgram = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

  const bondingCurveAta = getAssociatedTokenAddressSync(
    tokenMint,
    bondingCurveAddress,
    true,
    tokenProgram,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  const bondingCurveV2 = bondingCurveV2Pda(tokenMint);
  const feeRecipient = PumpFeeRecipients[
    Math.floor(Math.random() * PumpFeeRecipients.length)
  ];
  const axiomFee = AXIOM_FEE_ADDRESSES[
    Math.floor(Math.random() * AXIOM_FEE_ADDRESSES.length)
  ];

  // FLASH spends ALL of buyAmountLamports, so use estimated cost + 30% buffer
  const axiomSolAmount = (estimatedSolCost * BigInt(130)) / BigInt(100);

  // FLASH instruction data: 22 bytes
  const buffer = Buffer.alloc(22);
  buffer[0] = 0; // discriminator: buy
  buffer.writeBigUInt64LE(axiomSolAmount, 1);
  buffer.writeBigUInt64LE(tokenOut, 9);
  buffer[17] = 0; // ATA flag (0 = existing ATA)
  buffer[18] = 1; // hops
  buffer[19] = 27; // remaining accounts = 31 - 4
  buffer[20] = 0x32; // route param 1 (Gz9V path)
  buffer[21] = 0x3c; // route param 2

  return [
    new TransactionInstruction({
      programId: FLASH_PROGRAM_ID,
      keys: [
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },            // [0]  payer
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },           // [1]  payer (dup)
        { pubkey: axiomFee, isSigner: false, isWritable: true },                  // [2]  axiom fee
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },  // [3]  system
        { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [4]  FLASH
        { pubkey: GZ9V_ROUTER, isSigner: false, isWritable: false },              // [5]  Gz9V router
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },           // [6]  fee-state placeholder
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },           // [7]  vault placeholder
        { pubkey: GLOBAL_PDA, isSigner: false, isWritable: false },               // [8]  global PDA
        { pubkey: feeRecipient, isSigner: false, isWritable: true },              // [9]  pump fee recipient
        { pubkey: tokenMint, isSigner: false, isWritable: false },                // [10] mint
        { pubkey: bondingCurveAddress, isSigner: false, isWritable: true },       // [11] bonding curve
        { pubkey: bondingCurveAta, isSigner: false, isWritable: true },           // [12] bonding curve ATA
        { pubkey: userAta, isSigner: false, isWritable: true },                   // [13] user ATA
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },           // [14] payer (dup)
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },  // [15] system
        { pubkey: tokenProgram, isSigner: false, isWritable: false },             // [16] token program
        { pubkey: creatorVault, isSigner: false, isWritable: true },              // [17] creator vault
        { pubkey: PUMP_EVENT_AUTHORITY_PDA, isSigner: false, isWritable: false }, // [18] event authority
        { pubkey: PUMP_PROGRAM_ID, isSigner: false, isWritable: false },          // [19] pump program
        { pubkey: GLOBAL_VOLUME_ACCUMULATOR_PDA, isSigner: false, isWritable: true }, // [20] global vol acc
        { pubkey: userVolumeAccumulator, isSigner: false, isWritable: true },     // [21] user vol acc
        { pubkey: PUMP_FEE_CONFIG_PDA, isSigner: false, isWritable: true },       // [22] fee config
        { pubkey: PUMP_FEE_PROGRAM_ID, isSigner: false, isWritable: false },      // [23] fee program
        { pubkey: bondingCurveV2, isSigner: false, isWritable: false },           // [24] bonding curve v2
        { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [25] FLASH marker
        { pubkey: AXIOM_STATE_ACCOUNT, isSigner: false, isWritable: true },       // [26] FLASH state (5vPN)
        { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [27] padding
        { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [28] padding
        { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [29] padding
        { pubkey: FLASH_PROGRAM_ID, isSigner: false, isWritable: false },         // [30] padding
      ],
      data: buffer,
    }),
  ];
}

/**
 * Trojan buy: Pump-style instruction + fee instruction.
 */
export function getTrojanInstructions(params: RoutingParams): TransactionInstruction[] {
  const {
    tokenMint,
    bondingCurveAddress,
    creatorVault,
    associatedBondingCurve,
    userAta,
    payer,
    buyAmountLamports,
    tokenOut,
    userVolumeAccumulator,
    isToken2022 = true,
    slippageBps,
  } = params;
  const tokenProgram = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

  const bondingCurveAta = getAssociatedTokenAddressSync(
    tokenMint,
    bondingCurveAddress,
    true,
    tokenProgram,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  const buffer = Buffer.alloc(24);
  Buffer.from("66063d1201daebea", "hex").copy(buffer, 0);
  buffer.writeBigUInt64LE(tokenOut, 8);
  const slippageMultiplier = BigInt(10000 + slippageBps);
  const maxSolCost =
    (buyAmountLamports * slippageMultiplier) / BigInt(10000);
  buffer.writeBigUInt64LE(maxSolCost, 16);

  const bondingCurveV2 = bondingCurveV2Pda(tokenMint);
  const feeAmount = buyAmountLamports / BigInt(100);
  const trojanFeeInstr = getTrojanFeeInstruction(payer.publicKey, feeAmount);

  return [
    new TransactionInstruction({
      programId: PUMP_PROGRAM_ID,
      keys: [
        { pubkey: GLOBAL_PDA, isSigner: false, isWritable: false },
        { pubkey: new PublicKey("FWsW1xNtWscwNmKv6wVsU1iTzRN6wmmk3MjxRP5tT7hz"), isSigner: false, isWritable: true },
        { pubkey: tokenMint, isSigner: false, isWritable: false },
        { pubkey: bondingCurveAddress, isSigner: false, isWritable: true },
        { pubkey: bondingCurveAta, isSigner: false, isWritable: true },
        { pubkey: userAta, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: tokenProgram, isSigner: false, isWritable: false },
        { pubkey: creatorVault, isSigner: false, isWritable: true },
        { pubkey: PUMP_EVENT_AUTHORITY_PDA, isSigner: false, isWritable: false },
        { pubkey: PUMP_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: GLOBAL_VOLUME_ACCUMULATOR_PDA, isSigner: false, isWritable: true },
        { pubkey: userVolumeAccumulator, isSigner: false, isWritable: true },
        { pubkey: PUMP_FEE_CONFIG_PDA, isSigner: false, isWritable: true },
        { pubkey: PUMP_FEE_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: bondingCurveV2, isSigner: false, isWritable: false },
      ],
      data: buffer,
    }),
    trojanFeeInstr,
  ];
}

function getTrojanFeeInstruction(
  userPublicKey: PublicKey,
  solAmount: bigint
): TransactionInstruction {
  const discriminator = Buffer.from("d4061eae9317ec37", "hex");
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(solAmount, 0);
  const instructionData = Buffer.concat([discriminator, buf]);
  return new TransactionInstruction({
    keys: [
      { pubkey: userPublicKey, isSigner: true, isWritable: true },
      { pubkey: TROJAN_FEE_RECIPIENT, isSigner: false, isWritable: true },
      { pubkey: new PublicKey("jitodontfront111111111111111115999581111111"), isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    programId: TROJAN_PROGRAM_ID,
    data: instructionData,
  });
}

/**
 * Photon buy: direct Pump buy + real Photon fee collection via BSfD6 program.
 *
 * Pattern (from real Photon tx 2iMedojmoaAmSkVR...):
 *   1. createAccountWithSeed  – temp WSOL account (rent + fee lamports)
 *   2. initializeAccount      – init as WSOL token account
 *   3. Pump bonding-curve buy – native SOL
 *   4. Photon fee collection  – closes WSOL account, transfers fee to vault
 *
 * GMGN labels "Photon" because BSfD6 is invoked as a top-level instruction.
 */
export function getPhotonInstruction(params: RoutingParams): TransactionInstruction[] {
  const {
    tokenMint,
    bondingCurveAddress,
    creatorVault,
    userAta,
    payer,
    buyAmountLamports,
    estimatedSolCost,
    tokenOut,
    userVolumeAccumulator,
    isToken2022 = true,
    slippageBps,
  } = params;
  const tokenProgram = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

  const bondingCurveAta = getAssociatedTokenAddressSync(
    tokenMint,
    bondingCurveAddress,
    true,
    tokenProgram,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  // --- Pump buy instruction (bonding curve) ---
  const buffer = Buffer.alloc(24);
  Buffer.from("66063d1201daebea", "hex").copy(buffer, 0);
  buffer.writeBigUInt64LE(tokenOut, 8);
  const slippageMultiplier = BigInt(10000 + slippageBps);
  const maxSolCost = (buyAmountLamports * slippageMultiplier) / BigInt(10000);
  buffer.writeBigUInt64LE(maxSolCost, 16);

  const bondingCurveV2 = bondingCurveV2Pda(tokenMint);
  const feeRecipient = PumpFeeRecipients[
    Math.floor(Math.random() * PumpFeeRecipients.length)
  ];

  const pumpBuyIx = new TransactionInstruction({
    programId: PUMP_PROGRAM_ID,
    keys: [
      { pubkey: GLOBAL_PDA, isSigner: false, isWritable: false },
      { pubkey: feeRecipient, isSigner: false, isWritable: true },
      { pubkey: tokenMint, isSigner: false, isWritable: false },
      { pubkey: bondingCurveAddress, isSigner: false, isWritable: true },
      { pubkey: bondingCurveAta, isSigner: false, isWritable: true },
      { pubkey: userAta, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
      { pubkey: creatorVault, isSigner: false, isWritable: true },
      { pubkey: PUMP_EVENT_AUTHORITY_PDA, isSigner: false, isWritable: false },
      { pubkey: PUMP_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: GLOBAL_VOLUME_ACCUMULATOR_PDA, isSigner: false, isWritable: true },
      { pubkey: userVolumeAccumulator, isSigner: false, isWritable: true },
      { pubkey: PUMP_FEE_CONFIG_PDA, isSigner: false, isWritable: true },
      { pubkey: PUMP_FEE_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: bondingCurveV2, isSigner: false, isWritable: false },
    ],
    data: buffer,
  });

  // --- Temp WSOL account for Photon fee collection ---
  const feeAmount = estimatedSolCost / BigInt(100);
  const seed = randomSeed();
  const wsolAccount = deriveWithSeed(payer.publicKey, seed, TOKEN_PROGRAM_ID);

  const createWsolIx = SystemProgram.createAccountWithSeed({
    fromPubkey: payer.publicKey,
    newAccountPubkey: wsolAccount,
    basePubkey: payer.publicKey,
    seed,
    lamports: TOKEN_ACCOUNT_RENT + Number(feeAmount),
    space: TOKEN_ACCOUNT_SIZE,
    programId: TOKEN_PROGRAM_ID,
  });

  const initWsolIx = createInitializeAccountInstruction(
    wsolAccount,
    NATIVE_MINT,
    payer.publicKey,
    TOKEN_PROGRAM_ID
  );

  // --- Photon fee collection (discriminator 3cadf767045d8230) ---
  // Timestamp must be in the future relative to the block time; +300s buffer
  // prevents "Expired" (error 6000) from network/block-inclusion delay.
  const photonData = Buffer.alloc(25);
  Buffer.from("3cadf767045d8230", "hex").copy(photonData, 0);
  photonData.writeBigUInt64LE(BigInt(Math.floor(Date.now() / 1000) + 300), 8);
  photonData.writeBigUInt64LE(feeAmount, 16);
  photonData[24] = 0;

  const photonFeeIx = new TransactionInstruction({
    programId: PHOTON_PROGRAM_ID,
    keys: [
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: wsolAccount, isSigner: false, isWritable: true },
      { pubkey: PHOTON_FEE_VAULT, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: photonData,
  });

  return [createWsolIx, initWsolIx, pumpBuyIx, photonFeeIx];
}

/**
 * BullX buy: direct Pump buy + tiny random SOL transfer (50-1000 lamports) to BullX fee wallet.
 * Mimics the on-chain fingerprint of a BullX user.
 */
const BULLX_FEE_ADDRESS = new PublicKey(
  "39azUYFWPz3VHgKCf3VChUwbpURdCHRxjWVowf5jUJjg"
);

export function getBullxInstruction(params: RoutingParams): TransactionInstruction[] {
  const {
    tokenMint,
    bondingCurveAddress,
    creatorVault,
    userAta,
    payer,
    buyAmountLamports,
    tokenOut,
    userVolumeAccumulator,
    isToken2022 = true,
    slippageBps,
  } = params;
  const tokenProgram = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

  const bondingCurveAta = getAssociatedTokenAddressSync(
    tokenMint,
    bondingCurveAddress,
    true,
    tokenProgram,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  const buffer = Buffer.alloc(24);
  Buffer.from("66063d1201daebea", "hex").copy(buffer, 0);
  buffer.writeBigUInt64LE(tokenOut, 8);
  const slippageMultiplier = BigInt(10000 + slippageBps);
  const maxSolCost = (buyAmountLamports * slippageMultiplier) / BigInt(10000);
  buffer.writeBigUInt64LE(maxSolCost, 16);

  const bondingCurveV2 = bondingCurveV2Pda(tokenMint);
  const feeRecipient = PumpFeeRecipients[
    Math.floor(Math.random() * PumpFeeRecipients.length)
  ];

  const randomBullxFeeLamports = Math.floor(Math.random() * (1000 - 50 + 1)) + 50;
  const bullxFeeInstr = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: BULLX_FEE_ADDRESS,
    lamports: randomBullxFeeLamports,
  });

  return [
    new TransactionInstruction({
      programId: PUMP_PROGRAM_ID,
      keys: [
        { pubkey: GLOBAL_PDA, isSigner: false, isWritable: false },
        { pubkey: feeRecipient, isSigner: false, isWritable: true },
        { pubkey: tokenMint, isSigner: false, isWritable: false },
        { pubkey: bondingCurveAddress, isSigner: false, isWritable: true },
        { pubkey: bondingCurveAta, isSigner: false, isWritable: true },
        { pubkey: userAta, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: tokenProgram, isSigner: false, isWritable: false },
        { pubkey: creatorVault, isSigner: false, isWritable: true },
        { pubkey: PUMP_EVENT_AUTHORITY_PDA, isSigner: false, isWritable: false },
        { pubkey: PUMP_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: GLOBAL_VOLUME_ACCUMULATOR_PDA, isSigner: false, isWritable: true },
        { pubkey: userVolumeAccumulator, isSigner: false, isWritable: true },
        { pubkey: PUMP_FEE_CONFIG_PDA, isSigner: false, isWritable: true },
        { pubkey: PUMP_FEE_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: bondingCurveV2, isSigner: false, isWritable: false },
      ],
      data: buffer,
    }),
    bullxFeeInstr,
  ];
}

/**
 * Bloom buy: top-level bloom program invocation with bloom + zeroslot fee transfers.
 */
export function getBloomInstruction(params: RoutingParams): TransactionInstruction[] {
  const {
    tokenMint,
    creatorVault,
    userAta,
    payer,
    buyAmountLamports,
    userVolumeAccumulator,
  } = params;

  const bondingCurveAddress = bloomBondingCurvePda(tokenMint);
  const bondingCurveAta = getAssociatedTokenAddressSync(
    tokenMint,
    bondingCurveAddress,
    true,
    TOKEN_2022_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  const discriminator = Buffer.from("f1572738014d0e63", "hex");
  const fee = buyAmountLamports / BigInt(100);
  const slippagedSolAmount = buyAmountLamports + fee;
  const buf = Buffer.alloc(8 + 2 + 8 + 8 + 30 + 8 + 8, 0);

  let offset = 0;
  offset += 2;
  buf.writeBigUInt64LE(fee, offset);
  offset += 8;
  offset += 8;

  const flagsHex = "1c010a000b010c0003000d050301070108000e010f010500100111011218";
  Buffer.from(flagsHex, "hex").copy(buf, offset);
  offset += 30;

  Buffer.from("66063d1201daebea", "hex").copy(buf, offset);
  offset += 8;

  buf.writeBigUInt64LE(BigInt(0), offset);
  offset += 8;
  buf.writeBigUInt64LE(slippagedSolAmount, offset);

  const instructionData = Buffer.concat([discriminator, buf]);

  const bloomFeeIx = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: BLOOM_FEE_RECEIPMENT,
    lamports: Math.floor(0.003 * LAMPORTS_PER_SOL),
  });

  const zeroSlotFeeIx = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: BLOOM_ZERO_SLOT_FEE_ADDRESS,
    lamports: Math.floor(0.001 * LAMPORTS_PER_SOL),
  });

  const bloomIx = new TransactionInstruction({
    programId: BLOOM_PROGRAM_ID,
    keys: [
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: true },
      { pubkey: userAta, isSigner: false, isWritable: true },
      { pubkey: bondingCurveAddress, isSigner: false, isWritable: true },
      { pubkey: BLOOM_FEE_RECEIPMENT, isSigner: false, isWritable: true },
      { pubkey: PUMP_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: userVolumeAccumulator, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: BLOOM_PUMPFUN_GLOBAL, isSigner: false, isWritable: false },
      { pubkey: BLOOM_PUMP_FUN_FEE_RECIPIENT, isSigner: false, isWritable: true },
      { pubkey: tokenMint, isSigner: false, isWritable: false },
      { pubkey: bondingCurveAta, isSigner: false, isWritable: true },
      { pubkey: creatorVault, isSigner: false, isWritable: true },
      { pubkey: BLOOM_EVENT_AUTHORITY, isSigner: false, isWritable: false },
      { pubkey: BLOOM_GLOBAL_VOLUME_ACCUMULATOR, isSigner: false, isWritable: true },
      { pubkey: BLOOM_FEE_CONFIG_PDA, isSigner: false, isWritable: false },
      { pubkey: BLOOM_FEE_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: instructionData,
  });

  return [bloomFeeIx, zeroSlotFeeIx, bloomIx];
}
