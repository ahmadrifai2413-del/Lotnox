import { exerciseMock } from "./api-examples";
import { config } from "../src/config/env";
async function main() {
  const { PORT } = config();
  const origin = "http://127.0.0.1:" + PORT;
  const examples = await exerciseMock(async (path, body) => {
    const response = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    return { status: response.status, json: await response.json() };
  });
  const docs = await fetch(origin + "/docs");
  if (!docs.ok || !(await docs.text()).includes("swagger-ui-bundle"))
    throw Error("Swagger UI unavailable");
  console.log(
    "Mock HTTP checks passed:",
    Object.keys(examples).join(", "),
    ", Swagger UI",
  );
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : "Smoke check failed");
  process.exitCode = 1;
});
