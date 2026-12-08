import { config } from "../src/config/env";
import { providers, publicDevnet, Rpc } from "../src/rpc/client";
import { PredictDevnet } from "../src/prediction/adapter";
async function main() {
  const c = config();
  const publicCheck = process.argv.includes("--public");
  const upstreams = publicCheck ? [publicDevnet] : providers(c);
  if (!upstreams.length) {
    console.error("BLOCKED: configure the OrbitFlare Devnet RPC");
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
