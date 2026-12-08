import { createApp } from "./app";
import { config } from "./config/env";
async function main() {
  const c = config();
  const app = createApp({ config: c, logging: true });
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
