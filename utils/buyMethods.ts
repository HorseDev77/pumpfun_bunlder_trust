/**
 * Routing buy: Axiom, Photon, BullX, Bloom.
 * Rotate per tx: tx2 → axiom, tx3 → photon, tx4 → bullx, tx5 → bloom, ...
 * Trojan removed (uses jitodontfront account forbidden in Jito bundles).
 */
import { PublicKey, Keypair } from "@solana/web3.js";
import type { AccountInfo } from "@solana/web3.js";
import type { BondingCurve } from "@pump-fun/pump-sdk";
import type { OnlinePumpSdk } from "@pump-fun/pump-sdk";
import { TransactionInstruction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { createRequire } from "module";
import BN from "bn.js";

const require = createRequire(import.meta.url);
const { getBuySolAmountFromTokenAmount } = require("@pump-fun/pump-sdk");
import {
  getRoutingParams,
  getAxiomInstruction,
  getPhotonInstruction,
  getBullxInstruction,
  getBloomInstruction,
} from "./routingBuy.js";

export const ROUTING_BUY_METHODS = ["axiom", "photon", "bullx", "bloom"] as const;
export type RoutingBuyMethod = (typeof ROUTING_BUY_METHODS)[number];
export const NUM_ROUTING_BUY_METHODS = ROUTING_BUY_METHODS.length;

export type BuyMethodContext = {
  global: Awaited<ReturnType<OnlinePumpSdk["fetchGlobal"]>>;
  bondingCurveAccountInfo: AccountInfo<Buffer>;
  bondingCurve: BondingCurve;
};

/**
 * Get buy instructions for the given method index
 * (0 = axiom, 1 = photon, 2 = bullx, 3 = bloom).
 */
export async function getBuyInstructionsForMethod(
  methodIndex: number,
  buyer: Keypair,
  mint: PublicKey,
  tokenAmount: bigint,
  slippage: number,
  context: BuyMethodContext,
  buyMultiplier: number,
  extraSolBufferLamports: number
): Promise<TransactionInstruction[]> {
  const method = ROUTING_BUY_METHODS[methodIndex % NUM_ROUTING_BUY_METHODS] as RoutingBuyMethod;

  const amountBn = new BN(tokenAmount.toString());
  let solAmountBn = getBuySolAmountFromTokenAmount({
    global: context.global,
    feeConfig: null,
    mintSupply: context.bondingCurve.tokenTotalSupply,
    bondingCurve: context.bondingCurve,
    amount: amountBn,
  });
  const estimatedSolCost = BigInt(solAmountBn.toString());

  solAmountBn = new BN(
    Math.ceil(Number(solAmountBn.toString()) * buyMultiplier).toString()
  );
  if (extraSolBufferLamports > 0) {
    solAmountBn = solAmountBn.add(new BN(extraSolBufferLamports));
  }
  const buyAmountLamports = BigInt(solAmountBn.toString());

  const slippageBps = Math.round(slippage * 100);

  const routingSlippageBps = Math.min(5000, slippageBps + 2000);
  const routingTokenOut = (tokenAmount * BigInt(10000 - routingSlippageBps)) / BigInt(10000);
  const routingBuyAmountLamports = (buyAmountLamports * BigInt(103)) / BigInt(100);

  const params = getRoutingParams(
    mint,
    buyer,
    context.bondingCurve.creator,
    routingBuyAmountLamports,
    estimatedSolCost,
    routingTokenOut,
    routingSlippageBps,
    true
  );

  const userAta = getAssociatedTokenAddressSync(
    mint,
    buyer.publicKey,
    true,
    TOKEN_2022_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  const ataCreate = createAssociatedTokenAccountIdempotentInstruction(
    buyer.publicKey,
    userAta,
    buyer.publicKey,
    mint,
    TOKEN_2022_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  let instructions: TransactionInstruction[];
  switch (method) {
    case "axiom":
      instructions = getAxiomInstruction(params);
      break;
    case "photon":
      instructions = getPhotonInstruction(params);
      break;
    case "bullx":
      instructions = getBullxInstruction(params);
      break;
    case "bloom":
      instructions = getBloomInstruction(params);
      break;
    default:
      throw new Error(`Unknown routing method: ${method}`);
  }

  return [ataCreate, ...instructions];
}
