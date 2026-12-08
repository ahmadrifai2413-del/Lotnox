# Percolator access and SDK evidence

Read-only checks on 8 December 2026 WIB. The workspace had no Solana CLI config, default keypair, or supplied public role addresses at inspection time. No private key or wallet contents were read.

| Check | Observation |
|---|---|
| Playground `/`, `/create`, `/devnet-mint` | HTTP 200 after redirect to `/locked`, with waitlist content. |
| Playground `/api/markets` | HTTP 401. |
| Production domain `/devnet-mint` | HTTP 200 after redirect to `/waitlist`, with waitlist content. Only the public route was read. |
| Inferra `/integrate` | HTTP 200. H100 feed account, authorization and venue compatibility remain unverified. |
| Launch source | `playground` commit `806c3bc3c4f188c964f1fe3441697adab673dbe1`. The pinned app uses `@percolatorct/sdk` 8.0.0 and declares the same Devnet program IDs as the installed package. |
| SDK npm metadata | `@percolatorct/sdk@8.0.0`, `gitHead` `2a91014300238e6e6488e5ebd8a9cffca3c27d71`. npm reported 8.0.1 as the latest at the time. The probe uses the version pinned by Launch. |
| Solana Devnet | The [RPC probe](devnet-probe.json) observed both upgradeable-loader executables, decoded the published Percolator reference market, and verified its initialized 6-decimal legacy SPL mint. H100 records remain unknown. |
| RPC node version | The public Devnet endpoint returned `solana-core` `4.5.0-rc.1` and feature set `1591744305` for `getVersion`. Verify the active SBF requirements independently before A2 deployment. |
| Wrapper build provenance | The executable and SDK defaults match. The GitHub API lookup for the advertised wrapper source revision was rate limited, and the exact deployed build/ABI match remains unverified. |

[Pinned Launch source](https://github.com/dcccrypto/percolator-launch/tree/806c3bc3c4f188c964f1fe3441697adab673dbe1) · [Percolator playground](https://play.percolator.trade) · [Percolator guide](https://percolator.trade/guide) · [Inferra integration](https://index.inferra.trade/integrate)
