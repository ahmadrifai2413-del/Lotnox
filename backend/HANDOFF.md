# B1 handoff

Run the backend on port 4000. Fetch GET /openapi.json for the schemas of the available HTTP endpoints. GET /health reports liveness and GET /ready or GET /v1/capabilities reports feature availability. Responses include meta.mode, meta.network and meta.requestId. A blocked Devnet read returns HTTP 503 with INTEGRATION_BLOCKED. Inspect capability fields for each operation.

GET /v1/perp/market, GET /v1/perp/oracle and GET /v1/prediction/markets provide labeled mock reads. POST /v1/calculator/hedge accepts the section IV HedgeRequest in either mode. The exact RISK-1 payload and expected outputs are in tests/calculator.test.ts. Deterministic oracle and prediction fixtures live in src/perp/mock.ts and src/prediction/fixtures.ts. Mock perp capabilities describe the PRD fixture. Public order preparation and submission are outside B1.

Developer A can pass a PerpAdapter with createApp({ config, perp: adapter }). The B1 read routes validate mode provenance. Before real trading, review the adapter package, verified market, units, freshness and settlement evidence with A. No sibling package is required to install or run B1.
