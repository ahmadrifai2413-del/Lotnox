import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import * as contract from "../src/api/contracts";
import {
  BuyBody,
  ClaimBody,
  CloseBody,
  CollateralBody,
  SubmitBody,
  RelayBody,
} from "../src/api/requests";
import { openapi } from "../src/api/openapi";
import { market, oracle, fixtureClock } from "../src/perp/mock";
import { fixtureMarket, fixtureQuote } from "../src/prediction/fixtures";
import { lifecycleFixtures } from "../src/prediction/b2-fixtures";
const target = join(__dirname, "../docs/contract-v1");
mkdirSync(target, { recursive: true });
function save(name: string, v: unknown) {
  writeFileSync(join(target, name), JSON.stringify(v, null, 2) + "\n");
}
const registry = z.registry<{ id: string }>();
for (const [name, schema] of Object.entries(contract)) {
  if (name.endsWith("Schema") && schema instanceof z.ZodType)
    registry.add(schema, { id: name.slice(0, -6) });
}
for (const [id, schema] of Object.entries({
  BuyBody,
  ClaimBody,
  CloseBody,
  CollateralBody,
  SubmitBody,
  RelayBody,
}))
  registry.add(schema, { id });
save("prediction-fixtures.json", lifecycleFixtures);
save("schemas.json", z.toJSONSchema(registry));
save("openapi.json", openapi);
save("fixtures.json", {
  mode: "mock",
  network: "devnet",
  fixtureClock,
  perpMarket: market,
  oracle,
  predictionMarket: fixtureMarket,
  predictionQuote: fixtureQuote,
});

async function examples() {
  const { createApp } = await import("../src/app.js");
  const { PredictionStore } = await import(
    "../src/transaction/prediction-store.js"
  );
  const { config } = await import("../src/config/env.js");
  const { exerciseMock } = await import("./api-examples.js");
  const journal = new PredictionStore(":memory:", () =>
    Date.parse(fixtureClock),
  );
  const app = createApp({
    config: config({ MODE: "mock" }),
    intentStore: journal,
  });
  try {
    const examples = await exerciseMock(async (url, body) => {
      const r = await app.inject(
        body ? { url, method: "POST", payload: body } : { url, method: "GET" },
      );
      return { status: r.statusCode, json: r.json() };
    }, "fixture");
    const ids = new Map<string, string>();
    const stable = JSON.stringify(examples).replace(
      /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g,
      (id) => {
        if (!ids.has(id)) ids.set(id, "fixture-" + (ids.size + 1));
        return ids.get(id)!;
      },
    );
    save("api-examples.json", JSON.parse(stable));
  } finally {
    await app.close();
    journal.close();
  }
}
examples().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
