import { config } from "../src/config/env";
import { providers, Rpc } from "../src/rpc/client";
import { address, IntSchema } from "../src/api/contracts";
import { manifest } from "../src/prediction/manifest";
import { tokenData } from "../src/prediction/adapter";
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
  for (const [i, wallet] of addresses.entries()) {
    const [lamports, accounts] = await Promise.all([
      rpc.balance(wallet),
      rpc.tokens(wallet, manifest.collateralMint),
    ]);
    let total = 0n;
    const inspected = accounts.value.map((a) => {
      const { info } = tokenData.parse(a.account.data).parsed;
      if (
        a.account.executable ||
        a.account.owner !== manifest.tokenProgram ||
        info.mint !== manifest.collateralMint ||
        info.owner !== wallet ||
        info.tokenAmount.decimals !== 6
      )
        throw Error("Unexpected token account");
      total += BigInt(info.tokenAmount.amount);
      return { address: a.pubkey, atoms: info.tokenAmount.amount };
    });
    const role = roles[i]!;
    const required = (key: string) => {
      const s = process.env[key];
      return s
        ? BigInt(IntSchema.refine((v) => BigInt(v) > 0n).parse(s))
        : null;
    };
    const solMin = required(role + "_MIN_LAMPORTS"),
      tokenMin = role === "RESOLVER" ? 0n : required(role + "_MIN_MUSDC_ATOMS");
    const funded =
      solMin !== null &&
      tokenMin !== null &&
      lamports >= solMin &&
      total >= tokenMin;
    console.log(
      JSON.stringify({
        role,
        wallet,
        lamports: String(lamports),
        mUsdcAtoms: String(total),
        accounts: inspected,
        funded,
      }),
    );
    if (!funded) process.exitCode = 2;
  }
}
main().catch(() => {
  console.error(
    "BLOCKED: check three distinct public addresses, budgets, and Devnet RPC configuration",
  );
  process.exitCode = 2;
});
