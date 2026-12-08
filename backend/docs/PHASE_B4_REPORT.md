# Phase B4 verification

8 December 2026. Lotnox backend on `dev/backend`, based on `db56569`. Phase B4 builds on the existing B1–B3 backend and Shared Integration Contract v1.0. All changes are under `backend/`.

## Fixes

- The compiled server can load Developer A's reviewed adapter in Devnet mode through `PERP_ADAPTER_ENTRY`. Registry reads remain independent of venue execution. Readiness reports a paused or stale registry as degraded. Adapter failures map to the v1 error envelope with sanitized messages. Disabled collateral operations report unsupported.
- The SQLite retry lease now checks the latest stored retry evidence when claiming a send. This closes the race where a poll can record chain progress between the retry decision and lease acquisition. Primary submission provider failures now return a retryable RPC error with a sanitized message.

## Verification

- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm export:contract` passed. **79 tests passed across seven files**. Coverage includes signature checks, idempotency, RPC fallback, same-byte retry, durable recovery and duplicate submission prevention. Four regressions cover Phase B4 fixes.
- The compiled server started in mock and Devnet modes. The 14-exchange mock HTTP smoke suite passed, including both quote/preparation flows, the calculator, status lookup, write denials and Swagger. A mock intent remained readable after process restart. The Devnet server rejected lookup of that mock intent and returned a structured error for an unavailable relay.
- Compared all 26 exported method/path pairs and 33 types with the PRD. Developer A's `PerpAdapter` type at `48451df` matched in both directions. Developer F can use the smoke-tested HTTP examples. Frontend application verification is **BLOCKED** because the repository has no frontend branch or files.
- Developer A's adapter built from `48451df` and served the finalized public registry via the backend HTTP route. The registry was paused with a stale 3.50 USD/GPU-hour test observation at slot `530769260`. Readiness reported the registry as degraded and the venue as blocked. A's TypeScript build omitted the public IDL JSON. The smoke test copied A's checked-in IDL into the disposable build output. The [handoff](../HANDOFF.md) records the required artifact layout.

## Acceptance

| Gate            | Result                      | Evidence                                                                                                                                                                                                                                                 |
| --------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RISK-1          | PASS                        | Mock HTTP and calculator tests returned a USD 240 bill increase, USD 90 gross estimated PnL and USD 150 remaining before costs.                                                                                                                          |
| PM-1            | BLOCKED                     | A read-only check verified the PREDICT deployment, mint and DAO token account on public Devnet at finalized slot `530805120`. Sponsor RPCs, funded roles and the H100 pool quote, buy, resolution and claim still require live evidence.                 |
| TX-1            | PASS locally. Live BLOCKED. | The suite exercised signed-message verification, retry of identical bytes, ambiguous confirmation, conflict handling and process recovery with injected RPC. Live submission and reconciliation still require sponsor setup and an approved funded flow. |
| Perpetual venue | BLOCKED                     | The registry read succeeded. A verified H100 market, liquidity, order and close guarantees, and settlement evidence remain outstanding.                                                                                                                  |

Devnet activity was read-only. Submission tests used locally generated wallet signatures and injected RPC transports.
