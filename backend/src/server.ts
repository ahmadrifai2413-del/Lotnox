import { createApp } from "./app";
import { config } from "./config/env";
import { loadPerpAdapter } from "./perp/load";
async function main() {
  const c = config();
  const perp = await loadPerpAdapter(c).catch(() => {
    console.warn(
      "Configured perp adapter could not load. Perp integration is blocked.",
    );
    return undefined;
  });
  const app = createApp({ config: c, logging: true, perp });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      void app.close().catch(() => {
        process.exitCode = 1;
      });
    });
  await app.listen({ host: "127.0.0.1", port: c.PORT });
}
main().catch(() => {
  console.error("Lotnox backend startup failed. Check environment and port.");
  process.exitCode = 1;
});
