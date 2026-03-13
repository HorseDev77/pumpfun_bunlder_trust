import "dotenv/config";
import { connection } from "../config.js";
import { sellerKeypair, buyerKeypairs, MINT_ADDRESS } from "../settings.js";
import {
  PublicKey,
  ComputeBudgetProgram,
  TransactionMessage,
  VersionedTransaction,
  SystemProgram,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
} from "@solana/spl-token";
import {
  fetchBondingCurveState,
  getSellInstructions,
  getCloseSellerAtaInstruction,
} from "../utils/pumpSwap.js";
import bs58 from "bs58";

const TIP_ACCOUNT = new PublicKey("HWEoBxYs7ssKuudEjzjmpfJVX7Dvi7wescFsVx2L5yoY");

async function main() {
  const mint = new PublicKey(MINT_ADDRESS);
  const seller = sellerKeypair;
  const state = await fetchBondingCurveState(mint, seller.publicKey);
  const sellerAta = getAssociatedTokenAddressSync(
    mint, seller.publicKey, true, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID
  );
  const ataData = await getAccount(connection, sellerAta, "confirmed", TOKEN_2022_PROGRAM_ID);
  const sellAmount = ataData.amount;
  console.log("Selling", sellAmount.toString(), "tokens");

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const ixs = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 158_333 }),
    ...(await getSellInstructions(seller, mint, sellAmount, 10, state)),
    getCloseSellerAtaInstruction(seller.publicKey, mint),
    SystemProgram.transfer({ fromPubkey: seller.publicKey, toPubkey: TIP_ACCOUNT, lamports: 1_000_000 }),
  ];

  const msg = new TransactionMessage({
    payerKey: seller.publicKey, recentBlockhash: blockhash, instructions: ixs,
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([seller]);
  const sig = bs58.encode(tx.signatures[0]!);
  console.log("Sig:", sig);

  const sim = await connection.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed" });
  console.log("Sim:", sim.value.err ? "FAILED " + JSON.stringify(sim.value.err) : "OK (" + sim.value.unitsConsumed + " CU)");
  if (sim.value.err) return;

  const bloxUrl = "http://ny.solana.dex.blxrbdn.com";
  const auth = process.env.BLOXROUTE_AUTH_HEADER!;

  console.log("\n=== /api/v2/submit (individual) ===");
  const res = await fetch(bloxUrl + "/api/v2/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: auth },
    body: JSON.stringify({
      transaction: { content: Buffer.from(tx.serialize()).toString("base64") },
      skipPreFlight: true,
      frontRunningProtection: false,
    }),
  });
  console.log("Status:", res.status);
  console.log("Response:", (await res.text()).slice(0, 300));

  console.log("\nWaiting 12s...");
  await new Promise((r) => setTimeout(r, 12_000));
  const status = await connection.getSignatureStatuses([sig]);
  const s = status.value?.[0];
  console.log("On-chain:", s ? `found err=${JSON.stringify(s.err)} conf=${s.confirmationStatus}` : "NOT FOUND");
}

main().catch(console.error);
