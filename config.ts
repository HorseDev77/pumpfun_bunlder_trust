import "dotenv/config";
import { Connection } from "@solana/web3.js";

const retrieveEnv = (name: string): string => {
  const v = process.env[name] ?? "";
  if (!v) {
    console.error(`${name} is not set`);
    process.exit(1);
  }
  return v;
};

export const RPC_ENDPOINT = retrieveEnv("RPC_ENDPOINT");
export const RPC_WEBSOCKET_ENDPOINT = retrieveEnv("RPC_WEBSOCKET_ENDPOINT");

export const connection = new Connection(RPC_ENDPOINT, {
  wsEndpoint: RPC_WEBSOCKET_ENDPOINT,
  commitment: "confirmed",
});
