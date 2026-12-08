# Backend architecture

Fastify binds to loopback. createApp accepts parsed configuration, an RPC transport, a read adapter for perp, and logging configuration. The server assigns request IDs and logs the route pattern, method and HTTP status. Request bodies are capped at 32 KiB, reads are rate limited by client IP, and CORS is restricted to the configured frontend origin.

The schemas in src/api/contracts.ts mirror section III and IV of Shared Integration Contract v1.0. Runtime objects reject extra keys. The calculator parses decimal strings and works in integer atoms. Products retain their combined scale. Output uses the largest required scale, at least six digits. Unknown fees, funding and exposure propagate to the corresponding output. Mock fixtures never produce signed bytes.

Rpc exposes typed read operations to backend callers. Each attempt verifies genesis, finalized slot freshness and node health. Requests time out after four seconds per call. Each upstream gets at most two attempts with 75 ms backoff. A network mismatch disqualifies the provider immediately. A valid finalized read may fall back to Helius. Verification scripts use one provider at a time to preserve attribution. No HTTP endpoint accepts upstreams or raw transaction bytes. The SDK uses its CommonJS entry point under Node. Read-only prediction verification requires no wallet provider.

Liveness is independent of RPC. Readiness reports feature status with HTTP 200 so a frontend can use the calculator even when chain integrations are blocked. Trading, durable intents and write recovery belong to subsequent phases.
