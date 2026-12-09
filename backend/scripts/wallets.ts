import { existsSync } from "node:fs";
import { ApiError } from "../src/api/errors";
import { config } from "../src/config/env";
import { providers, Rpc } from "../src/rpc/client";
import { address, IntSchema } from "../src/api/contracts";
import { inspectWalletFunding } from "../src/prediction/adapter";
import { predictionCollateral } from "../src/prediction/manifest";
import { readSpec, specFile } from "../src/prediction/runtime";
async function main() {
  const rpc = new Rpc(providers(config()));
  const roles = ["TRADER", "RESOLVER", "LP"] as const;
  const addresses = roles.map((r) =>
    address.parse(process.env[r + "_ADDRESS"]),
  );
  if (new Set(addresses).size !== 3) throw Error("Duplicate role");
  if (process.argv.includes("--addresses")) {
    console.log(
      JSON.stringify(
        Object.fromEntries(roles.map((r, i) => [r, addresses[i]])),
      ),
    );
    return;
  }
  const collateral = predictionCollateral(
    existsSync(specFile())
      ? readSpec().demoCollateralMint
      : process.env.PREDICTION_DEMO_MINT || undefined,
  );
  for (const [i, wallet] of addresses.entries()) {
    const role = roles[i]!;
    const required = (key: string) => {
      const s = process.env[key];
      return s
        ? BigInt(IntSchema.refine((v) => BigInt(v) > 0n).parse(s))
        : null;
    };
    const solMin = required(role + "_MIN_LAMPORTS"),
      tokenMin = role === "RESOLVER" ? 0n : required(role + "_MIN_MUSDC_ATOMS");
    const result = await inspectWalletFunding(
      rpc,
      wallet,
      solMin,
      tokenMin,
      process.argv.includes("--all-token-accounts"),
      collateral,
    );
    if (collateral.symbol === "mUSDC") {
      console.log(JSON.stringify({ role, ...result }));
    } else {
      const { availableMusdcAtoms, mUsdcAtoms, ...wallet } = result;
      console.log(
        JSON.stringify({
          role,
          ...wallet,
          mint: collateral.mint,
          symbol: collateral.symbol,
          availableCollateralAtoms: availableMusdcAtoms,
          collateralAtoms: mUsdcAtoms,
        }),
      );
    }
    if (!result.funded) process.exitCode = 2;
  }
}
main().catch((error) => {
  console.error(
    error instanceof ApiError && error.code === "RPC_UNAVAILABLE"
      ? "BLOCKED: OrbitFlare could not complete a finalized wallet read"
      : "BLOCKED: check three distinct public addresses, budgets, and Devnet RPC configuration",
  );
  process.exitCode = 2;
});
