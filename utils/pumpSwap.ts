import {
  PublicKey,
  Keypair,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  createCloseAccountInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { createRequire } from "module";
import type { BondingCurve } from "@pump-fun/pump-sdk";
import type { OnlinePumpSdk } from "@pump-fun/pump-sdk";

const require = createRequire(import.meta.url);
const {
  OnlinePumpSdk: OnlinePumpSdkClass,
  PumpSdk,
  getBuySolAmountFromTokenAmount,
  getSellSolAmountFromTokenAmount,
} = require("@pump-fun/pump-sdk");
import type { AccountInfo } from "@solana/web3.js";
import BN from "bn.js";
import { connection } from "../config.js";
import { BUY_SOL_MULTIPLIER } from "../constants.js";

const onlineSdk = new OnlinePumpSdkClass(connection);
const sdk = new PumpSdk();

export type BondingCurveState = {
  global: Awaited<ReturnType<OnlinePumpSdk["fetchGlobal"]>>;
  bondingCurveAccountInfo: AccountInfo<Buffer>;
  bondingCurve: BondingCurve;
};

/**
 * Estimate SOL (lamports) needed per buy at current curve state.
 * Note: curve shifts after sell and each buy; these are rough estimates.
 */
export function estimateBuySolAmounts(
  parts: bigint[],
  global: Awaited<ReturnType<OnlinePumpSdk["fetchGlobal"]>>,
  bondingCurve: BondingCurve,
  buyMultiplier: number = 1
): bigint[] {
  return parts.map((amount) => {
    const amountBn = new BN(amount.toString());
    let solBn = getBuySolAmountFromTokenAmount({
      global,
      feeConfig: null,
      mintSupply: bondingCurve.tokenTotalSupply,
      bondingCurve,
      amount: amountBn,
    });
    solBn = new BN(Math.ceil(Number(solBn.toString()) * buyMultiplier).toString());
    return BigInt(solBn.toString());
  });
}

/**
 * Fetch global + bonding curve state for sell.
 */
export async function fetchBondingCurveState(
  mint: PublicKey,
  seller: PublicKey
): Promise<BondingCurveState> {
  const global = await onlineSdk.fetchGlobal();
  const { bondingCurveAccountInfo, bondingCurve } = await onlineSdk.fetchSellState(
    mint,
    seller,
    TOKEN_2022_PROGRAM_ID
  );
  return { global, bondingCurveAccountInfo, bondingCurve };
}

/**
 * Fetch bonding curve state for a buy (e.g. after sell when seller ATA may be closed).
 */
export async function fetchBondingCurveStateForBuy(
  mint: PublicKey,
  buyer: PublicKey
): Promise<BondingCurveState> {
  const global = await onlineSdk.fetchGlobal();
  const { bondingCurveAccountInfo, bondingCurve } = await onlineSdk.fetchBuyState(
    mint,
    buyer,
    TOKEN_2022_PROGRAM_ID
  );
  return { global, bondingCurveAccountInfo, bondingCurve };
}

/**
 * Get sell instructions (no compute budget, no close).
 * Caller should add compute budget and optionally close seller ATA after.
 * Pass pre-fetched state to avoid double fetch when batching with buys.
 *
 * Guards against Overflow 6024: when min_sol_output > realSolReserves, the Pump
 * program fails. We increase slippage so min_sol_output <= realSolReserves.
 */
export async function getSellInstructions(
  seller: Keypair,
  mint: PublicKey,
  amount: bigint,
  slippage: number,
  state?: BondingCurveState
): Promise<TransactionInstruction[]> {
  const { global, bondingCurveAccountInfo, bondingCurve } =
    state ?? (await fetchBondingCurveState(mint, seller.publicKey));

  const amountBn = new BN(amount.toString());
  const solAmount = getSellSolAmountFromTokenAmount({
    global,
    feeConfig: null,
    mintSupply: bondingCurve.tokenTotalSupply,
    bondingCurve,
    amount: amountBn,
  });

  const realReserves = bondingCurve.realSolReserves;
  const minSolOutput = solAmount.sub(
    solAmount.mul(new BN(Math.floor(slippage * 10))).div(new BN(1000))
  );
  let effectiveSlippage = slippage;
  if (minSolOutput.gt(realReserves) && solAmount.gt(new BN(0))) {
    if (realReserves.eq(new BN(0))) {
      throw new Error(
        "Bonding curve has 0 realSolReserves; cannot sell into empty curve (Overflow 6024)"
      );
    }
    const requiredReduction =
      100 * (1 - Number(realReserves.toString()) / Number(solAmount.toString()));
    effectiveSlippage = Math.min(99, Math.ceil(requiredReduction));
    if (effectiveSlippage > slippage) {
      console.warn(
        `[Sell] realSolReserves (${realReserves.toString()}) < min_sol_output; increasing slippage ${slippage}% -> ${effectiveSlippage}% to avoid Overflow 6024`
      );
    }
  }

  const sellIxs = await sdk.sellInstructions({
    global,
    bondingCurveAccountInfo,
    bondingCurve,
    mint,
    user: seller.publicKey,
    amount: amountBn,
    solAmount,
    slippage: effectiveSlippage,
    tokenProgram: TOKEN_2022_PROGRAM_ID,
    mayhemMode: false,
  });

  return sellIxs;
}

/**
 * Get close seller ATA instruction (after full sell).
 * Pump uses allowOwnerOffCurve=true for token accounts.
 */
export function getCloseSellerAtaInstruction(
  seller: PublicKey,
  mint: PublicKey
): TransactionInstruction {
  const associatedUser = getAssociatedTokenAddressSync(
    mint,
    seller,
    true,
    TOKEN_2022_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  return createCloseAccountInstruction(
    associatedUser,
    seller,
    seller,
    [],
    TOKEN_2022_PROGRAM_ID
  );
}

/**
 * Get buy instructions for a single buyer: idempotent ATA create + buy.
 * Uses current bonding curve state; caller should use higher slippage for multi-buy.
 */
export async function getBuyInstructions(
  buyer: Keypair,
  mint: PublicKey,
  tokenAmount: bigint,
  slippage: number,
  global: Awaited<ReturnType<OnlinePumpSdk["fetchGlobal"]>>,
  bondingCurveAccountInfo: AccountInfo<Buffer>,
  bondingCurve: BondingCurve,
  buyMultiplier: number = BUY_SOL_MULTIPLIER,
  extraSolBufferLamports: number = 0
): Promise<TransactionInstruction[]> {
  const { associatedUserAccountInfo } = await onlineSdk.fetchBuyState(
    mint,
    buyer.publicKey,
    TOKEN_2022_PROGRAM_ID
  );

  const amountBn = new BN(tokenAmount.toString());
  let solAmountBn = getBuySolAmountFromTokenAmount({
    global,
    feeConfig: null,
    mintSupply: bondingCurve.tokenTotalSupply,
    bondingCurve,
    amount: amountBn,
  });
  solAmountBn = new BN(
    Math.ceil(Number(solAmountBn.toString()) * buyMultiplier).toString()
  );
  if (extraSolBufferLamports > 0) {
    solAmountBn = solAmountBn.add(new BN(extraSolBufferLamports));
  }

  // SDK creates (mint, user, true) ATA when needed - don't add redundant (false) create
  return await sdk.buyInstructions({
    global,
    bondingCurveAccountInfo,
    bondingCurve,
    associatedUserAccountInfo: associatedUserAccountInfo ?? null,
    mint,
    user: buyer.publicKey,
    amount: amountBn,
    solAmount: solAmountBn,
    slippage,
    tokenProgram: TOKEN_2022_PROGRAM_ID,
  });
}
