# Developer A implementation plan

| Phase | PRD mapping | Tasks and evidence |
|---|---|---|
| A1 | Technical design, integration contract I–III, PERP-1 | Pin the Percolator Launch source and SDK. Check Solana Devnet genesis, wrapper and matcher accounts, market owner, mint, signer fee balances, and access to H100 setup. Document oracle, LP, matcher, keeper, mint, denomination, and safe-close conclusions in a per-market manifest and read-only probe. |
| A1 | Custom-program spike, SC-1 | Implement and test registry/oracle source independently. Capture its PDA, state, initializer, authority rotation, price bounds, and freshness design. Separate host evidence from Anchor and Devnet evidence. |
| A1 | Integration contract III | Freeze public TypeScript signatures and exercise the blocked Devnet adapter. Expose independent registry availability and explicit unavailable venue values. |
| A2.1 | SC-1 | Complete. Built the sBPFv3 ELF, generated the IDL, ran LiteSVM, and verified deployment, atomic setup, publication, and finalized account reads on Devnet. The registry client remains independent from venue availability. [Finalized evidence](evidence/registry-a2-finalized.json) |
| A2.2 | PERP-1/2/3 | Use only documented venue access. Verify H100 collateral, oracle authority, LP/matcher and keeper. After access and approval, publish two test prices, crank, open one long, close with concurrent-fill and limit-price guarantees, and reconcile actual fill, remainder, PnL, fees, and funding. |
| A3 | Integration contract I–III and VII | Finalize adapter and generated artifacts, package handoff, contract tests with B, acceptance evidence, and README/HANDOFF. Enable short and standalone collateral operations only with their own verified evidence. |
