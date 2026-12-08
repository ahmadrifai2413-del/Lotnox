# Developer A rules

- Implement inside `perp/`. Use PRD-Developer-A.md and its Shared Integration Contract v1.0 as the specification. Keep the package independently installable and avoid imports from `backend/` and `frontend/`.
- Use Solana Devnet for remote RPC and explicitly verify cluster identity before account checks. Local isolated tests may use generated test keys. Get the user's approval before sending external transactions, deploying, committing, or pushing. Keep wallet secrets and RPC credentials out of files tracked by Git, command output, and evidence.
- Validate deployment identity, executable status, account ownership, mint, decimals, authorities, and program/SDK ABI before enabling an integration. Record unknown values as `null` with verification status `UNVERIFIED`. Treat a trade as verified only after confirmation and reconciliation.
- Follow shared v1 method names, fields, nullability, units, and provenance. Use canonical integer strings at JSON boundaries and checked integer arithmetic. Mock data belongs exclusively in tests or an explicitly mock transport. Reject unsupported operations and fail closed when evidence is missing.
- Use Anchor signer, PDA, discriminator, and owner checks. The registry is a separate reference for H100. Trading collateral and settlement remain with the venue. Require a venue execution-time no-flip guarantee before exposing `safeClose`.
- Record reproducible commands, actual outcomes, relevant slots, and sanitized blockers in `PROGRESS.md` and `evidence/`. Report SC-1 and PERP-1/2/3 separately.
