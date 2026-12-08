# Developer A implementation plan

| Phase | PRD mapping | Tasks and evidence |
|---|---|---|
| A1 | Technical design, integration contract I–III, PERP-1 | Pin the Percolator Launch source and SDK. Check Solana Devnet genesis, wrapper and matcher accounts, market owner, mint, signer fee balances, and access to H100 setup. Document oracle, LP, matcher, keeper, mint, denomination, and safe-close conclusions in a per-market manifest and read-only probe. |
| A1 | Custom-program spike, SC-1 | Implement and test registry/oracle source independently. Capture its PDA, state, initializer, authority rotation, price bounds, and freshness design. Separate host evidence from Anchor and Devnet evidence. |
| A1 | Integration contract III | Freeze public TypeScript signatures and exercise the blocked Devnet adapter. Expose independent registry availability and explicit unavailable venue values. |
| A2 | SC-1 | Run SBF build and Anchor account/instruction tests. Generate IDL with the selected program identity and wire the registry client. With approval, deploy to Devnet and record deployment, initialization, publication, and verified account reads. |
| A2 | PERP-1/2/3 | Verify/obtain H100 collateral, oracle authority, LP/matcher and keeper. With approval, publish two test prices, crank, open one long, close safely with a concurrent-fill guarantee, and reconcile actual fill, remainder, PnL, fees, and funding. |
| A3 | Integration contract I–III and VII | Finalize adapter and generated artifacts, package handoff, contract tests with B, acceptance evidence, and README/HANDOFF. Enable short and standalone collateral operations only with their own verified evidence. |
