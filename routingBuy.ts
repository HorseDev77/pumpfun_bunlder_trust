import { Connection, VersionedTransaction, PublicKey, TransactionMessage, TransactionInstruction, LAMPORTS_PER_SOL, SYSVAR_RENT_PUBKEY } from "@solana/web3.js";
import { EVENT_AUTHORITY, getBondingCurve, GLOBAL_VOLUME_ACCUMULATOR, PUMP_FEE_CONFIG_ID, PUMP_FEE_PROGRAM_ID, PUMPFUN_PROGRAM_ID, createPumpBuyInstruction } from "./utils";
import { Keypair } from "@solana/web3.js";
import { createAssociatedTokenAccountInstruction, getAssociatedTokenAddress, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { SystemProgram } from "@solana/web3.js";
import { connection } from "../config";
import { ASSOCIATED_PROGRAM_ID } from "@project-serum/anchor/dist/cjs/utils/token";
import { BULLX_FEE_ADDRESS } from "./common/constants";
import logger from "../common/utils/logger";

const AXIOM_PROGRAM_ID = new PublicKey("FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9");

const TROJAN_PROGRAM_ID = new PublicKey("troY36YiPGqMyAYCNbEqYCdN2tb91Zf7bHcQt7KUi61");
const TROJAN_FEE_RECIPIENT = new PublicKey("9yMwSPk9mrXSN7yDHUuZurAh1sjbJsfpUqjZ7SvVtdco")

const PHOTON_PROGRAM_ID = new PublicKey("BSfD6SHZigAfDWSjzD5Q41jw8LmKwtmjskPH9XW1mrRW");
const PHOTON_FEE_VAULT = new PublicKey("AVUCZyuT35YSuj4RH7fwiyPu82Djn2Hfg7y2ND2XcnZH");

// New Axiom fee address (from new program transactions)
const AXIOM_FEE_ADDRESS = new PublicKey("4FobGn5ZWYquoJkxMzh2VUAWvV36xMgxQ3M7uG1pGGhd");
// New Axiom fee recipient (different from old FWsW1xNtWscwNmKv6wVsU1iTzRN6wmmk3MjxRP5tT7hz)
const AXIOM_FEE_RECIPIENT = new PublicKey("G5UZAVbAf46s7cKWoyKu8kYTip9DGTpbLZ2qa9Aq69dP");

// ****** Routing Buy ****** //
export const createPumpFunRoutingBuyInstruction = async (
  tokenMint: PublicKey,
  bondingCurve: PublicKey,
  creatorVault: PublicKey,
  associatedBondingCurve: PublicKey,
  userAta: PublicKey,
  payer: Keypair,
  buyAmount: bigint,
  tokenOut: bigint,
  userVolumeAccumulator: PublicKey,
  isToken2022: boolean = true,
  isMayhemMode: boolean = false,
  programId = PUMPFUN_PROGRAM_ID,
  slippageBps: number = 2000,
  routingPlatform?: 'axiom' | 'trojan' | 'photon' | 'bullx' | null,
): Promise<TransactionInstruction[]> => {
  let instructions: TransactionInstruction[] = [];
  
  // Use provided routing platform, or fall back to random selection
  let platformNumber: number;
  if (routingPlatform) {
    // Map platform name to case number
    const platformMap: Record<string, number> = {
      'axiom': 1,
      'trojan': 2,
      'photon': 3,
      'bullx': 4,
    };
    platformNumber = platformMap[routingPlatform] || Math.floor(Math.random() * 6) + 1;
  } else {
    // Fall back to random selection for backwards compatibility
    platformNumber = Math.floor(Math.random() * 6) + 1;
  }
  
  switch (platformNumber) {
    case 1:
      instructions = await getAxiomInstruction(
        tokenMint,
        bondingCurve,
        creatorVault,
        associatedBondingCurve,
        userAta,
        payer,
        buyAmount,
        tokenOut,
        userVolumeAccumulator,
        isToken2022,
        isMayhemMode,
        programId,
        slippageBps,
      )
      break;

    case 2:

      instructions = await getTrojanInstructions(
        tokenMint,
        bondingCurve,
        creatorVault,
        associatedBondingCurve,
        userAta,
        payer,
        buyAmount,
        tokenOut,
        userVolumeAccumulator,
        isToken2022,
        isMayhemMode,
        programId,
        slippageBps,
      )
      break;
    case 3:
      instructions = await getPhotonInstruction(
        tokenMint,
        bondingCurve,
        creatorVault,
        associatedBondingCurve,
        userAta,
        payer,
        buyAmount,
        tokenOut,
        userVolumeAccumulator,
        isToken2022,
        isMayhemMode,
        programId,
        slippageBps,
      )
      break;
    case 4:
      instructions = await getBullXInstructions(
        tokenMint,
        bondingCurve,
        creatorVault,
        associatedBondingCurve,
        userAta,
        payer,
        buyAmount,
        tokenOut,
        userVolumeAccumulator,
        isToken2022,
        isMayhemMode,
        programId,
        slippageBps,
      )
      break;
    default:
      throw new Error(`Invalid routing option: ${platformNumber}`);
  }

  return instructions;
}

export const getAxiomInstruction = async (
  tokenMint: PublicKey,
  bondingCurve: PublicKey,
  creatorVault: PublicKey,
  associatedBondingCurve: PublicKey,
  userAta: PublicKey,
  payer: Keypair,
  buyAmount: bigint,
  tokenOut: bigint,
  userVolumeAccumulator: PublicKey,
  isToken2022: boolean = true,
  isMayhemMode: boolean = false,
  programId = PUMPFUN_PROGRAM_ID,
  slippageBps: number = 2000,
) => {

  const instructions: TransactionInstruction[] = [];


  const tokenProgram = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

  // New Axiom program uses 20 bytes (not 17)
  // Byte 0: Discriminator (0 = buy)
  // Bytes 1-8: Buy amount in lamports (u64 LE)
  // Bytes 9-16: Min tokens out (u64 LE)
  // Bytes 17-19: Extra bytes (00000104) - possibly version or flags
  const data = Buffer.alloc(20);
  data.writeUInt8(0, 0);                    // Discriminator: 0 = buy
  data.writeBigUInt64LE(buyAmount, 1);      // sol amount (bytes 1-8)
  data.writeBigUInt64LE(tokenOut, 9);        // token SOL amount (bytes 9-16)
  data.writeUInt8(0, 17);                    // Extra byte 1: 0
  data.writeUInt8(1, 18);                   // Extra byte 2: 1
  data.writeUInt8(4, 19);                   // Extra byte 3: 4

  // New Axiom program (FLASH) uses 23 accounts
  // Based on transaction: 5jk5GmQ162gQDUmkJztzEUxrULN1imn96sv7mpXnzKaVMJ6en8NdnwayN1rEsSWA8yWg4myqU3stUBkocdBcaoeG
  // Account order verified from actual transaction
  instructions.push(new TransactionInstruction({
    programId: AXIOM_PROGRAM_ID, // New FLASH program
    keys: [
      // 0-1: Payer (appears twice in new program)
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      
      // 2: Axiom fee account (new address: 4FobGn5ZWYquoJkxMzh2VUAWvV36xMgxQ3M7uG1pGGhd)
      { pubkey: AXIOM_FEE_ADDRESS, isSigner: false, isWritable: true },
      
      // 3: System Program
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      
      // 4: New Axiom program itself
      { pubkey: AXIOM_PROGRAM_ID, isSigner: false, isWritable: false },
      

      { pubkey: AXIOM_PROGRAM_ID, isSigner: false, isWritable: false },
      
      // 6: GLOBAL (PumpFun)
      { pubkey: new PublicKey("4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf"), isSigner: false, isWritable: false },
      
      // 7: Fee recipient (NEW: G5UZAVbAf46s7cKWoyKu8kYTip9DGTpbLZ2qa9Aq69dP)
      { pubkey: AXIOM_FEE_RECIPIENT, isSigner: false, isWritable: true },
      
      // 8: Token mint
      { pubkey: tokenMint, isSigner: false, isWritable: false },
      
      // 9: Bonding curve
      { pubkey: bondingCurve, isSigner: false, isWritable: true },
      
      // 10: Associated bonding curve
      { pubkey: associatedBondingCurve, isSigner: false, isWritable: true },
      
      // 11: User ATA
      { pubkey: userAta, isSigner: false, isWritable: true },
      
      // 12: Payer (again)
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      
      // 13: System Program (again)
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      
      // 14: Token Program
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
      
      // 15: Creator vault
      { pubkey: creatorVault, isSigner: false, isWritable: true },
      
      // 16: Event Authority
      { pubkey: EVENT_AUTHORITY, isSigner: false, isWritable: false },
      
      // 17: PumpFun Program
      { pubkey: PUMPFUN_PROGRAM_ID, isSigner: false, isWritable: false },
      
      // 18: Global Volume Accumulator
      { pubkey: GLOBAL_VOLUME_ACCUMULATOR, isSigner: false, isWritable: true },
      
      // 19: User Volume Accumulator (CNDxn3xqH48xD37FybePU4qovpjtXBKpjhRJWkwMSQFf in transaction, but using passed parameter)
      // Note: In the transaction, this is CNDxn3xqH48xD37FybePU4qovpjtXBKpjhRJWkwMSQFf (global state)
      // But we need to use the user volume accumulator parameter
      { pubkey: userVolumeAccumulator, isSigner: false, isWritable: true },
      
      // 20: Pump Fee Config
      { pubkey: PUMP_FEE_CONFIG_ID, isSigner: false, isWritable: false },
      
      // 21: Pump Fee Program
      { pubkey: PUMP_FEE_PROGRAM_ID, isSigner: false, isWritable: false },
      
      // 22: New Axiom program (again)
      { pubkey: AXIOM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: data
  }));

  // Note: The new Axiom program handles fee transfers internally, so we don't need to add a separate fee instruction

  return instructions;
}

export const getTrojanInstructions = async (
  tokenMint: PublicKey,
  bondingCurve: PublicKey,
  creatorVault: PublicKey,
  associatedBondingCurve: PublicKey,
  userAta: PublicKey,
  payer: Keypair,
  buyAmount: bigint,
  tokenOut: bigint,
  userVolumeAccumulator: PublicKey,
  isToken2022: boolean = true,
  isMayhemMode: boolean = false,
  programId = PUMPFUN_PROGRAM_ID,
  slippageBps: number = 2000,
) => {

  const instructions: TransactionInstruction[] = [];

  const tokenProgram = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

  const buffer = Buffer.alloc(24);

  let offset = 0;

  // Write discriminator (8 bytes)
  Buffer.from('66063d1201daebea', 'hex').copy(buffer, offset);
  offset += 8;

  // Write amount (u64, little-endian) - minimum token amount expected (tokenOut)
  // Trojan uses the same format as PumpFun: tokenOut first, then max_sol_cost
  buffer.writeBigUInt64LE(tokenOut, offset);
  offset += 8;

  // Write max_sol_cost (u64, little-endian) - maximum SOL cost with slippage
  const slippageMultiplier = BigInt(10000 + slippageBps);
  const maxSolCost = (buyAmount * slippageMultiplier) / BigInt(10000);
  buffer.writeBigUInt64LE(maxSolCost, offset);

  console.log("buffer", buffer.toString('hex'))

  const bondingCurveAta = await getAssociatedTokenAddress(tokenMint, bondingCurve, true, tokenProgram);


  instructions.push(new TransactionInstruction({
    programId: PUMPFUN_PROGRAM_ID,
    keys: [
      { pubkey: new PublicKey("4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf"), isSigner: false, isWritable: false },
      { pubkey: new PublicKey("FWsW1xNtWscwNmKv6wVsU1iTzRN6wmmk3MjxRP5tT7hz"), isSigner: false, isWritable: true },
      { pubkey: tokenMint, isSigner: false, isWritable: false },
      { pubkey: bondingCurve, isSigner: false, isWritable: true },
      { pubkey: bondingCurveAta, isSigner: false, isWritable: true },
      { pubkey: userAta, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
      { pubkey: creatorVault, isSigner: false, isWritable: true },
      { pubkey: EVENT_AUTHORITY, isSigner: false, isWritable: false },
      { pubkey: PUMPFUN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: GLOBAL_VOLUME_ACCUMULATOR, isSigner: false, isWritable: true },
      { pubkey: userVolumeAccumulator, isSigner: false, isWritable: true },
      { pubkey: PUMP_FEE_CONFIG_ID, isSigner: false, isWritable: true },
      { pubkey: PUMP_FEE_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: buffer
  }));

  // Fee amount (1% of buyAmount) - same as Photon implementation
  const feeAmount = buyAmount / BigInt(100);
  const feeInstr = await getTrojanFeeInstruction(payer.publicKey, feeAmount)

  instructions.push(feeInstr)

  return instructions;
}

export const getTrojanFeeInstruction = async (
  userPublicKey: PublicKey,
  solAmount: bigint,
) => {

  const discriminator = Buffer.from('d4061eae9317ec37', 'hex');
  const buf = Buffer.alloc(8);
  let offset = 0;
  buf.writeBigUInt64LE(solAmount, offset);

  const instructionData = Buffer.concat([discriminator, buf]);

  console.log(instructionData.toString('hex'));
  const trojanFeeInstr: TransactionInstruction = new TransactionInstruction({
    keys: [
      { pubkey: userPublicKey, isSigner: true, isWritable: true },
      { pubkey: TROJAN_FEE_RECIPIENT, isSigner: false, isWritable: true },
      { pubkey: new PublicKey("jitodontfront111111111111111115999581111111"), isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    programId: TROJAN_PROGRAM_ID,
    data: instructionData,
  });

  return trojanFeeInstr;
}

export const getPhotonInstruction = async (
  tokenMint: PublicKey,
  bondingCurve: PublicKey,
  creatorVault: PublicKey,
  associatedBondingCurve: PublicKey,
  userAta: PublicKey,
  payer: Keypair,
  buyAmount: bigint,
  tokenOut: bigint,
  userVolumeAccumulator: PublicKey,
  isToken2022: boolean = true,
  isMayhemMode: boolean = false,
  programId = PUMPFUN_PROGRAM_ID,
  slippageBps: number = 2000,
) => {

  const instructions: TransactionInstruction[] = [];

  console.log("isToken2022", isToken2022)
  const tokenProgram = isToken2022 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;

  let offset = 0;
  const discriminator = Buffer.from("52e177e74e1d2d46", "hex")

  // Use current Unix timestamp (in seconds) with a minimal buffer to account for transaction processing time
  // Photon uses the timestamp to calculate expected reserves and validate slippage
  // A smaller buffer (30 seconds) reduces the mismatch between expected and actual reserves
  // Photon has an expiration check, so we add 30 seconds to prevent expiration during simulation/execution
  const currentTimestamp = Math.floor(Date.now() / 1000) + 30;

  // Fee amount (1% of buyAmount)
  const feeAmount = buyAmount / BigInt(100);
  const effectiveBuyAmount = buyAmount - feeAmount;

  // Log Photon buy parameters
  logger.info("[Photon Buy] Creating Photon instruction with parameters:", {
    tokenMint: tokenMint.toBase58(),
    wallet: payer.publicKey.toBase58(),
    buyAmountLamports: buyAmount.toString(),
    buyAmountSOL: Number(buyAmount) / LAMPORTS_PER_SOL,
    photonFeeLamports: feeAmount.toString(),
    photonFeeSOL: Number(feeAmount) / LAMPORTS_PER_SOL,
    effectiveBuyAmountLamports: effectiveBuyAmount.toString(),
    effectiveBuyAmountSOL: Number(effectiveBuyAmount) / LAMPORTS_PER_SOL,
    tokenOut: tokenOut.toString(),
    tokenOutFormatted: Number(tokenOut) / 1_000_000, // Assuming 6 decimals
    timestamp: currentTimestamp,
    isToken2022,
    note: "Photon instruction data structure: timestamp, effectiveBuyAmount, tokenOut, feeAmount"
  });

  // IMPORTANT: Photon instruction data structure (40 bytes):
  // Bytes 0-7:   Discriminator (52e177e74e1d2d46)
  // Bytes 8-15:  Timestamp (u64)
  // Bytes 16-23: Effective Buy Amount (buyAmount - feeAmount) - NOT feeAmount!
  // Bytes 24-31: Token Out (minimum acceptable with slippage applied)
  // Bytes 32-39: Fee Amount (Photon's 1% fee) - NOT buyAmount!
  const buf = Buffer.alloc(32);
  buf.writeBigUInt64LE(BigInt(currentTimestamp), offset);
  offset += 8;
  buf.writeBigUInt64LE(effectiveBuyAmount, offset); // Position 2: effectiveBuyAmount (NOT feeAmount)
  offset += 8;
  buf.writeBigUInt64LE(tokenOut, offset);
  offset += 8;
  buf.writeBigUInt64LE(feeAmount, offset); // Position 4: feeAmount (NOT buyAmount)

  const instructionData = Buffer.concat([discriminator, buf]);

  instructions.push(new TransactionInstruction({
    programId: PHOTON_PROGRAM_ID,
    keys: [
      { pubkey: new PublicKey("4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf"), isSigner: false, isWritable: false },
      { pubkey: new PublicKey("9rPYyANsfQZw3DnDmKE3YCQF5E8oD89UXoHn9JFEhJUz"), isSigner: false, isWritable: true },
      { pubkey: EVENT_AUTHORITY, isSigner: false, isWritable: false },
      { pubkey: tokenMint, isSigner: false, isWritable: false },
      { pubkey: bondingCurve, isSigner: false, isWritable: true },
      { pubkey: associatedBondingCurve, isSigner: false, isWritable: true },
      { pubkey: userAta, isSigner: false, isWritable: true },

      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: PHOTON_FEE_VAULT, isSigner: false, isWritable: true },
      { pubkey: PUMPFUN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: ASSOCIATED_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: creatorVault, isSigner: false, isWritable: true },
      { pubkey: GLOBAL_VOLUME_ACCUMULATOR, isSigner: false, isWritable: true },
      { pubkey: userVolumeAccumulator, isSigner: false, isWritable: true },
      { pubkey: PUMP_FEE_CONFIG_ID, isSigner: false, isWritable: true },
      { pubkey: PUMP_FEE_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: instructionData
  }));

  return instructions;
}


export const getBullXInstructions = async (
  tokenMint: PublicKey,
  bondingCurve: PublicKey,
  creatorVault: PublicKey,
  associatedBondingCurve: PublicKey,
  userAta: PublicKey,
  payer: Keypair,
  buyAmount: bigint,
  tokenOut: bigint,
  userVolumeAccumulator: PublicKey,
  isToken2022: boolean = true,
  isMayhemMode: boolean = false,
  programId = PUMPFUN_PROGRAM_ID,
  slippageBps: number = 2000,
) => {
  const instructions: TransactionInstruction[] = [];

  // Use standard Pumpfun buy instruction
  const pumpBuyInstruction = createPumpBuyInstruction(
    tokenMint,
    bondingCurve,
    creatorVault,
    associatedBondingCurve,
    userAta,
    payer,
    buyAmount,
    tokenOut,
    userVolumeAccumulator,
    isToken2022,
    isMayhemMode,
    programId,
    slippageBps,
  );

  instructions.push(pumpBuyInstruction);

  // Add BullX fee transfer (random amount between 50-1000 lamports)
  const randomBullxFeeLamports = Math.floor(Math.random() * (1000 - 50 + 1)) + 50;
  const bullxFeeInstruction = SystemProgram.transfer({
    fromPubkey: payer.publicKey,
    toPubkey: new PublicKey(BULLX_FEE_ADDRESS),
    lamports: BigInt(randomBullxFeeLamports),
  });

  instructions.push(bullxFeeInstruction);

  return instructions;
}