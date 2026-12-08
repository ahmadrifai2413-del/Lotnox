import { pathToFileURL } from "node:url";
import type { Config } from "../config/env";
import type { PerpAdapter } from "../api/contracts";

export async function loadPerpAdapter(
  c: Config,
): Promise<PerpAdapter | undefined> {
  if (c.MODE !== "devnet" || !c.PERP_ADAPTER_ENTRY) return undefined;
  const { createPerpAdapter } = (await import(
    pathToFileURL(c.PERP_ADAPTER_ENTRY).href
  )) as {
    createPerpAdapter: (config: {
      mode: "devnet";
      registryRpcUrl: string;
    }) => PerpAdapter;
  };
  return createPerpAdapter({
    mode: "devnet",
    registryRpcUrl: "https://api.devnet.solana.com",
  });
}
