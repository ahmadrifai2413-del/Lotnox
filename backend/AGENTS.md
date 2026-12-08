# Lotnox Developer B

Work within backend/. Read the root PRD-Developer-B.md and preserve Shared Integration Contract v1.0. Coordinate changes to field names, nullability, RPC semantics or units with A and F. Keep the backend installable without sibling packages. Register API changes in the shared endpoint registry, run pnpm export:contract, and exercise pnpm smoke against the compiled mock server.

Use strict TypeScript, bigint financial arithmetic, explicit mint, units and scale. Serialize financial integers as canonical strings. Keep missing costs null. Preserve safe-integer limits for slots, heights and basis points.

Use fixed Devnet providers and verified account owners. Pass all writes through a public intent validation and durable signature reservation. Never create a new message during timeout recovery. Keep mock data and signing paths isolated. Accept only public wallet addresses in the API and inspection scripts. Keep authorities separate and redact credentials from evidence.

Run lint, formatting, typecheck, tests and build after code changes. Distinguish unit evidence from finalized Devnet reads. Obtain user approval before external transactions, funding, market creation, deployment, commits or pushes. Stop at the requested phase.
