import { PublicKey } from "@solana/web3.js";

export const PUMP_FUN_PROGRAM_ID = new PublicKey(
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"
);

export const GLOBAL_ACCOUNT = new PublicKey(
  "4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf"
);

export const SLIPPAGE = Number(process.env.SLIPPAGE ?? "15");
export const PRIORITY_FEE = Number(process.env.PRIORITY_FEE ?? "0.0001");
export const COMPUTE_UNITS = 600_000;
/** Multiplier for buy SOL to account for curve shift after sell (conservative) */
export const BUY_SOL_MULTIPLIER = 1.5;
/** Higher multiplier for buys in bundle tx2 (curve shifted by sell + tx1 buys) */
export const JITO_TX2_BUY_MULTIPLIER = 5;
