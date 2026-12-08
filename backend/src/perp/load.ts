import { pathToFileURL } from "node:url";
import type { Config } from "../config/env";
import type { PerpAdapter } from "../api/contracts";

export async function loadPerpAdapter(
  c: Config,
): Promise<PerpAdapter | undefined> {
  if (c.MODE !== "devnet") return undefined;
  // Runtime resolution keeps backend typechecking independent of the local SDK.
  const entry = c.PERP_ADAPTER_ENTRY
    ? pathToFileURL(c.PERP_ADAPTER_ENTRY).href
    : "@compute-market/perp";
  const { createPerpAdapter } = (await import(entry)) as {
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
