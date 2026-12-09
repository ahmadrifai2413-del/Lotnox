import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { receipt } from "./receipt";
import { Rpc } from "../rpc/client";
import type { MarketLifecycle, Preview } from "../prediction/lifecycle";
import { manifest } from "../prediction/manifest";
import { PredictionStore } from "./prediction-store";
type Balance = {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
};
export function deltas(pre: Balance[], post: Balance[], owner: string) {
  const mints = new Set(
    [...pre, ...post].filter((b) => b.owner === owner).map((b) => b.mint),
  );
  return Object.fromEntries(
    [...mints].map((mint) => {
      const total = (rows: Balance[]) =>
        rows
          .filter((b) => b.owner === owner && b.mint === mint)
          .reduce((sum, b) => sum + BigInt(b.uiTokenAmount.amount), 0n);
      const before = total(pre),
        after = total(post);
      return [
        mint,
        {
          before: before.toString(),
          after: after.toString(),
          delta: (after - before).toString(),
        },
      ];
    }),
  );
}
export async function reconcile(
  id: string,
  store: PredictionStore,
  rpc: Rpc,
  market: MarketLifecycle,
) {
  const row = store.get(id);
  const p = JSON.parse(row.payload) as Preview;
  if (p.market !== market.identity.market.toBase58())
    throw Error("Intent belongs to a different frozen market");
  if (!row.signature || row.status === "confirmed" || row.status === "failed")
    return row;
  const sig = row.signature;
  const collateral = market.collateralAsset;
  const checked = await receipt(row, store, rpc, p.transaction);
  if (!checked) return store.get(id);
  const { tx, meta: confirmed } = checked;
  const userOperation = p.operation === "buy" || p.operation === "claim";
  if (
    (userOperation || p.operation === "fund") &&
    (!confirmed.meta.preTokenBalances || !confirmed.meta.postTokenBalances)
  ) {
    store.observed(id, "unknown", {
      chainConfirmation: "finalized",
      reconciliation: "unavailable",
    });
    return store.get(id);
  }
  const keys = tx.compileMessage().accountKeys;
  const balances = (rows: Balance[]) =>
    userOperation
      ? rows.filter((b) => {
          if (
            b.owner !== p.signer ||
            b.uiTokenAmount.decimals !== 6 ||
            ![
              collateral.mint,
              market.yes.toBase58(),
              market.no.toBase58(),
            ].includes(b.mint)
          )
            return false;
          return keys[b.accountIndex]?.equals(
            getAssociatedTokenAddressSync(
              new PublicKey(b.mint),
              new PublicKey(p.signer),
              true,
            ),
          );
        })
      : rows;
  const changes = deltas(
    balances(confirmed.meta.preTokenBalances ?? []),
    balances(confirmed.meta.postTokenBalances ?? []),
    p.signer,
  );
  const observed = await market.pool();
  if (observed.slot < confirmed.slot)
    throw Error("Market read predates transaction");
  const vault = await market.collateralAndOutcomes();
  const collateralChange = changes[collateral.mint];
  const collateralDelta = collateralChange
    ? BigInt(collateralChange.delta)
    : null;
  const token = p.expected.outcome === "YES" ? market.yes : market.no;
  const outcomeChange = changes[token.toBase58()];
  const tokenDelta = outcomeChange ? BigInt(outcomeChange.delta) : null;
  let verified = false;
  switch (p.operation) {
    case "create":
      verified = observed.state.authority.toBase58() === p.signer;
      break;
    case "fund": {
      const lp = await rpc.owned(
        market.sdk.lpPosition(market.identity.market, tx.feePayer!).toBase58(),
        manifest.programId,
      );
      verified =
        lp.context.slot >= confirmed.slot &&
        collateralDelta === -BigInt(p.requiredMusdcAtoms);
      break;
    }
    case "resolve":
      verified =
        observed.state.resolved &&
        observed.state.winningSide === (p.expected.outcome === "YES" ? 1 : 2);
      break;
    case "buy":
      verified =
        collateralDelta === -BigInt(p.requiredMusdcAtoms) &&
        tokenDelta !== null &&
        tokenDelta >= BigInt(p.expected.minOut!);
      break;
    case "claim":
      verified =
        collateralDelta === BigInt(p.expected.claimable!) &&
        tokenDelta === -collateralDelta &&
        outcomeChange?.after === "0" &&
        observed.state.resolved &&
        observed.state.winningSide === (p.expected.outcome === "YES" ? 1 : 2);
      break;
  }
  const position = ["buy", "claim"].includes(p.operation)
    ? await market.position(p.signer)
    : null;
  if (position) {
    const actual =
      p.expected.outcome === "YES" ? position.yesBalance : position.noBalance;
    if (
      position.source !== "venue" ||
      position.wallet !== p.signer ||
      position.marketId !== manifest.marketId ||
      position.observedSlot < confirmed.slot ||
      actual?.mint !== token.toBase58() ||
      (position.observedSlot === confirmed.slot &&
        actual.atoms !== outcomeChange?.after)
    )
      verified = false;
    if (
      p.operation === "claim" &&
      (position.outcome !== p.expected.outcome ||
        [market.yes, market.no].some(
          (m) => BigInt(changes[m.toBase58()]?.after ?? "0") !== 0n,
        ))
    )
      verified = false;
  }
  store.observed(id, verified ? "confirmed" : "unknown", {
    signature: sig,
    slot: confirmed.slot,
    chainConfirmation: "finalized",
    actualFeeLamports: String(confirmed.meta.fee),
    changes,
    position,
    result: position
      ? {
          predictionPosition: position,
          balanceDelta: collateralChange
            ? {
                mint: collateral.mint,
                decimals: manifest.collateralDecimals,
                symbol: collateral.symbol,
                atoms: collateralChange.delta,
              }
            : null,
        }
      : null,
    vault,
    requested: p.expected,
    requiredMusdcAtoms: p.requiredMusdcAtoms,
    reconciliation: verified ? "verified" : "mismatch",
  });
  return store.get(id);
}
