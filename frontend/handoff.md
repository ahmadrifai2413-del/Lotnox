# Frontend handoff · F1

## Scope

The frontend follows PRD v1.4 and the frontend integration contract v1.0. F1 consists of the dashboard shell, both market tabs, wallet-independent bill simulator, capability and market reads, and demo wallet. Open, close, settlement, PREDICT buying and claiming, and real wallet signing are outside F1. Only frontend/ was changed.

## Design references

- Spade uses a large, compact headline and a quiet technical frame. The opening pairs the GPU bill question with an original exploded accelerator illustration. The orange silicon die links the primary action to the hardware subject. [Spade](https://spade.com/)
- Lightspark and Jasper retain one clear promise while motion and surrounding detail change. Compute Market puts motion into tab entry and number changes, with stable values and controls. [Lightspark](https://www.lightspark.com/) · [Jasper](https://www.jasper.ai/)
- Teak and Givingli keep the primary action obvious at phone widths. Weav shows a direct guided starting point, and Intercom retains clear product navigation at narrow widths. The example is available without signup, and product switching stays close to it. [Teak](https://teak.io/) · [Givingli](https://givingli.com/) · [Weav](https://weav.com/) · [Intercom](https://www.intercom.com/)

All seven homepages returned HTTP 200 in Chrome at desktop and mobile widths. Spade mobile, both Lightspark widths, Intercom desktop, and Jasper mobile required a retry with image and font requests blocked, so those browser observations covered structure and text rather than complete visual assets.

The industrial redesign uses the installed unslop skill for a single product-specific visual and the gpt-taste skill for asymmetric composition and display typography. The hero uses a local WebP. The light calculator groups the three editable scenario results together, with both product tabs next to the dark market preview. Pico is an original CSS character. Selecting a result gives Pico a new pose and updates a one-sentence explanation. The UI keeps its content in reduced-motion mode. Motion’s React documentation was reviewed for state-linked animation and accessibility. Scoped CSS transitions were sufficient at this phase and keep animation dependencies out of the bundle. [Motion for React](https://motion.dev/docs/react) · [Motion accessibility](https://motion.dev/docs/react-accessibility)

## Local run and verification

Run `pnpm install --frozen-lockfile` and `pnpm dev` in `frontend/`. See the README for mock scenarios, tabs, and test commands. Node.js 22.15.0 and pnpm 10.11.0 were used locally.

See [check evidence](./evidence/checks.md), [desktop](./evidence/dashboard-1440.png), [tablet](./evidence/dashboard-768.png), [mobile](./evidence/dashboard-360.png), and [YES/NO](./evidence/prediction-1440.png).

## Integration boundary

The F1 client is typed for the active v1 read and calculator paths. Later integration requires B's compatible OpenAPI, readiness and capability results, validated market fixtures and real devnet deployment evidence. Configure `NEXT_PUBLIC_API_BASE_URL` to the approved B API and set `NEXT_PUBLIC_APP_MODE=devnet` only once the real transport is implemented. Mock envelopes and provenance must continue to fail devnet validation. Verify the two markets independently against their actual capabilities before enabling execution.

The mock tests cover a demo wallet. Phantom, Solflare, devnet market reads and signatures, submit/confirmation, and verified position changes remain blocked. No state changes, signed bytes, or Explorer links were produced by the demo.
