import { config } from "../src/config/env";
import { providers, Rpc, type Provider } from "../src/rpc/client";
import { PredictDevnet } from "../src/prediction/adapter";
async function main() {
  const c = config();
  const publicCheck = process.argv.includes("--public");
  const upstreams: Provider[] = publicCheck
    ? [{ name: "public-devnet", url: "https://api.devnet.solana.com" }]
    : providers(c);
  if (!publicCheck && upstreams.length < 2) {
    console.error(
      "BLOCKED: both sponsor endpoints required for cross-verification",
    );
    process.exitCode = 2;
  }
  for (const upstream of upstreams) {
    const rpc = new Rpc([upstream]);
    try {
      const deployment = await new PredictDevnet(rpc).verifyDeployment();
      console.log(
        JSON.stringify({
          provider: upstream.name,
          network: "devnet",
          commitment: "finalized",
          height: await rpc.height(),
          ...deployment,
        }),
      );
    } catch {
      console.error(
        "BLOCKED: deployment verification failed on " + upstream.name,
      );
      process.exitCode = 2;
    }
  }
}
main().catch(() => {
  console.error("Invalid verification configuration");
  process.exitCode = 1;
});
