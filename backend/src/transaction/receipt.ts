import { utils } from "@anchor-lang/core";
import { Rpc } from "../rpc/client";
import type { PredictionStore, RecordRow } from "./prediction-store";
import { decode } from "./message";
import type { UnsignedTransaction } from "../api/contracts";

// Persist chain evidence before venue reads. A second process may already have
// finished this intent, so journal transitions never overwrite a terminal status.
export async function receipt(
  row: RecordRow,
  store: PredictionStore,
  rpc: Rpc,
  expected: UnsignedTransaction,
) {
  const sig = row.signature!;
  const reports = await rpc.observeAfterTimeout(sig),
    statuses = reports.flatMap((r) =>
      r.observation?.value[0] ? [r.observation.value[0]] : [],
    );
  const final = statuses.find((s) => s.confirmationStatus === "finalized");
  const chainConfirmation = final
    ? "finalized"
    : statuses.some((s) => s.confirmationStatus === "confirmed")
      ? "confirmed"
      : statuses.some((s) => s.confirmationStatus === "processed")
        ? "processed"
        : null;
  const conflict =
    (statuses.some((s) => s.err !== null) &&
      statuses.some((s) => s.err === null)) ||
    statuses.some(
      (s) => s.confirmationStatus === "finalized" && s.slot !== final?.slot,
    ) ||
    (!!final &&
      reports.some(
        (r) =>
          r.observation &&
          r.observation.context.slot >= final.slot &&
          r.observation.value[0] === null,
      ));
  const prior = JSON.parse(row.evidence ?? "{}");
  const chain = chainConfirmation ?? prior.chainConfirmation ?? null;
  const evidence = {
    chainConfirmation: chain,
    reconciliation:
      conflict || (!final && prior.reconciliation === "mismatch")
        ? "mismatch"
        : "pending",
    reports,
  };
  store.observed(
    row.id,
    chain === "processed" && !conflict ? "submitted" : "unknown",
    evidence,
  );
  if (!final || conflict) return null;
  const meta = await rpc.transaction(sig);
  if (!meta) {
    store.observed(row.id, "unknown", {
      ...evidence,
      reconciliation: "unavailable",
    });
    return null;
  }
  const tx = decode(meta.transaction[0]);
  if (
    meta.slot !== final.slot ||
    (meta.meta.err === null) !== (final.err === null) ||
    !tx.signature ||
    utils.bytes.bs58.encode(tx.signature) !== sig ||
    !tx.verifySignatures() ||
    !tx
      .serializeMessage()
      .equals(decode(expected.transactionBase64).serializeMessage())
  ) {
    store.observed(row.id, "unknown", {
      ...evidence,
      reconciliation: "mismatch",
    });
    return null;
  }
  if (final.err !== null) {
    store.observed(row.id, "failed", {
      ...evidence,
      reconciliation: "verified",
    });
    return null;
  }
  return { meta, tx };
}
