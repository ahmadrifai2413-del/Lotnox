# F1 verification · 8 December 2026

Environment: Windows, Node.js 22.15.0, pnpm 10.11.0, Next.js 16.5.1, and local Google Chrome.

| Check | Result | Evidence |
|---|---|---|
| pnpm install | PASS | Pinned dependencies installed and pnpm-lock.yaml generated. |
| pnpm lint | PASS | ESLint exited zero with zero warnings allowed. |
| pnpm typecheck | PASS | Next route types generated and strict TypeScript exited zero. |
| pnpm test | PASS | Vitest: 2 files, 15 passing tests. Includes exact USD fixture, signed and unknown costs, integer precision, malformed inputs, and rejected mock provenance in devnet validation. |
| pnpm build | PASS | Production compilation, TypeScript, and page data collection passed. The shell route is rendered on demand. |
| pnpm e2e | PASS | Playwright: 4 passing tests in Chrome. Includes preset, editing and reset, keyboard tabs, demo wallet connect/disconnect, stale/unknown/blocked reads, reduced motion, and zero axe WCAG A/AA violations on the tested initial screen widths. |
| Production smoke | PASS | Preview returned HTTP 200 with the 300-hour example and all three fixture amounts. |
| Real devnet | BLOCKED | The F1 transport blocks devnet. No real wallet, RPC, quote, transaction, signature, or on-chain settlement was tested. |

The browser observed zero backend or external requests during the mock example. At 360, 768, and 1440 CSS pixels there was no horizontal page overflow. The reduced-motion check verified animation transitions were disabled. These are local checks for F1, independent of on-chain acceptance.

- [Desktop](./dashboard-1440.png)
- [Tablet](./dashboard-768.png)
- [Mobile](./dashboard-360.png)
- [H100 YES/NO](./prediction-1440.png)
