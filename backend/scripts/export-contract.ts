import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import * as contract from "../src/api/contracts";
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
