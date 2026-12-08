# Compute Market frontend

- Follow PRD-Frontend and the shared integration contract v1.0. Keep changes inside frontend/.
- F1 covers the responsive shell, deterministic mock data, fake wallet, capability reads, and local bill simulation. Execution and live integration require a later phase.
- Keep mock transport in-process. Keep mock fixtures, signed data, and transaction evidence separate. Validate wire envelopes, mode, network, units, and integer strings. Use BigInt for financial calculations.
- Preserve keyboard access, visible focus, support for reduced motion, and clear states for unavailable values. Verify with lint, typecheck, tests, and build before handoff. Ask before committing or pushing.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
