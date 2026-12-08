import { Transaction } from "@solana/web3.js";
import { utils } from "@anchor-lang/core";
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
  const observations = await rpc.observeAfterTimeout(sig);
  const statuses = observations.flatMap((o) =>
    o.observation?.value[0] ? [o.observation.value[0]] : [],
  );
  const finalized = statuses.filter(
    (s) => s.confirmationStatus === "finalized",
  );
  if (
    finalized.some((s) => s.err !== null) &&
    finalized.every((s) => s.err !== null)
  ) {
    store.observed(id, "failed", { sig, observations });
    return store.get(id);
  }
  if (!finalized.length || finalized.some((s) => s.err !== null)) {
    store.observed(id, "unknown", { sig, observations });
    return store.get(id);
  }
  store.observed(id, "unknown", {
    signature: sig,
    chainConfirmation: "finalized",
    reconciliation: "pending",
  });
  const confirmed = await rpc.transaction(sig);
  if (!confirmed || confirmed.meta.err !== null) return store.get(id);
  const tx = Transaction.from(Buffer.from(confirmed.transaction[0], "base64")),
    expected = Transaction.from(
      Buffer.from(p.transaction.transactionBase64, "base64"),
    );
  if (
    !tx.signature ||
    utils.bytes.bs58.encode(tx.signature) !== sig ||
    !tx.serializeMessage().equals(expected.serializeMessage()) ||
    !tx.verifySignatures()
  )
    throw Error("Confirmed message differs from approved message");
  const changes = deltas(
    confirmed.meta.preTokenBalances,
    confirmed.meta.postTokenBalances,
    p.signer,
  );
  const observed = await market.pool();
  if (observed.slot < confirmed.slot)
    throw Error("Market read predates transaction");
  const vault = await market.collateralAndOutcomes();
  const collateralChange = changes[manifest.collateralMint];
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
        tokenDelta === -collateralDelta;
      break;
  }
  const position = ["buy", "claim"].includes(p.operation)
    ? await market.position(p.signer)
    : null;
  if (position && position.observedSlot < confirmed.slot) verified = false;
  store.observed(id, verified ? "confirmed" : "unknown", {
    signature: sig,
    slot: confirmed.slot,
    actualFeeLamports: String(confirmed.meta.fee),
    changes,
    position,
    vault,
    requested: p.expected,
    requiredMusdcAtoms: p.requiredMusdcAtoms,
    reconciliation: verified ? "verified" : "mismatch",
  });
  return store.get(id);
}
