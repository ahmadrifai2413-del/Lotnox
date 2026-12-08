import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { ApiError } from "../api/errors";
import { hash } from "../prediction/specification";
import type { PredictionQuote, TxStatus } from "../api/contracts";
export type RecordRow = {
  id: string;
  binding: string;
  payload: string;
  signature: string | null;
  status: TxStatus;
  evidence: string | null;
  updated: number;
  created: number;
  lease: number;
  subject: string | null;
};
export class PredictionStore {
  readonly db: DatabaseSync;
  constructor(
    path: string,
    readonly now: () => number = Date.now,
  ) {
    this.db = new DatabaseSync(path);
    try {
      this.db.exec(
        `PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS quotes (id TEXT PRIMARY KEY, spec TEXT NOT NULL, data TEXT NOT NULL);CREATE TABLE IF NOT EXISTS intents (id TEXT PRIMARY KEY, binding TEXT NOT NULL, request TEXT NOT NULL UNIQUE, resource TEXT NOT NULL, payload TEXT NOT NULL, signature TEXT UNIQUE, status TEXT NOT NULL, evidence TEXT);`,
      );
      this.db.exec("BEGIN IMMEDIATE");
      this.db.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS pending_signed ON intents(resource) WHERE signature IS NOT NULL AND status IN ('submitted','unknown'); DROP INDEX IF EXISTS pending",
      );
      const columns = this.db.prepare("PRAGMA table_info(intents)").all();
      for (const name of ["created", "updated", "lease"])
        if (!columns.some((c) => c.name === name))
          this.db.exec(
            `ALTER TABLE intents ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`,
          );
      if (!columns.some((c) => c.name === "subject")) {
        this.db.exec(
          "ALTER TABLE intents ADD COLUMN subject TEXT; UPDATE intents SET subject=coalesce(json_extract(payload,'$.signer'),json_extract(payload,'$.publicIntent.wallet')) || '/' || coalesce(json_extract(payload,'$.market'),json_extract(payload,'$.publicIntent.marketId'))",
        );
      }
      this.db.exec(
        "CREATE INDEX IF NOT EXISTS pending_subject ON intents(subject) WHERE signature IS NOT NULL AND status IN ('submitted','unknown')",
      );
      this.db.exec(
        "CREATE INDEX IF NOT EXISTS quote_expiry ON quotes(julianday(json_extract(data,'$.expiresAt'))); CREATE UNIQUE INDEX IF NOT EXISTS reviewed_quote ON intents(json_extract(payload,'$.request.quoteId')) WHERE json_extract(payload,'$.publicIntent') IS NOT NULL AND json_extract(payload,'$.request.quoteId') IS NOT NULL; COMMIT",
      );
    } catch (error) {
      try {
        this.db.close();
      } catch {
        // Preserve the initialization failure for the caller.
      }
      throw error;
    }
  }
  putQuote<T extends { expiresAt: string }>(spec: string, id: string, data: T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const cutoff = new Date(this.now()).toISOString();
      this.db
        .prepare(
          "DELETE FROM quotes WHERE julianday(json_extract(data,'$.expiresAt')) <= julianday(?)",
        )
        .run(cutoff);
      this.db
        .prepare(
          "DELETE FROM quotes WHERE rowid IN (SELECT rowid FROM quotes ORDER BY rowid LIMIT max(0,(SELECT count(*) FROM quotes)-4095))",
        )
        .run();
      this.db
        .prepare("INSERT INTO quotes VALUES (?,?,?)")
        .run(id, spec, JSON.stringify(data));
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  readQuote(spec: string, id: string) {
    const row = this.db
      .prepare("SELECT data FROM quotes WHERE id=? AND spec=?")
      .get(id, spec);
    if (!row) throw new ApiError("QUOTE_EXPIRED", "Request a new quote", 409);
    return JSON.parse(String(row.data)) as unknown;
  }
  invalidateQuote(spec: string, id: string) {
    this.db.prepare("DELETE FROM quotes WHERE id=? AND spec=?").run(id, spec);
    throw new ApiError(
      "SLIPPAGE_EXCEEDED",
      "Terms changed. Review a new quote",
      409,
    );
  }
  saveQuote(spec: string, q: PredictionQuote) {
    this.putQuote(spec, q.quoteId, q);
    return q;
  }
  quote(spec: string, id: string, wallet: string) {
    const row = this.db
      .prepare("SELECT data FROM quotes WHERE id=? AND spec=?")
      .get(id, spec);
    if (!row) throw new ApiError("QUOTE_EXPIRED", "Quote unavailable", 409);
    const q = JSON.parse(String(row.data)) as PredictionQuote;
    if (q.wallet !== wallet)
      throw new ApiError(
        "INTENT_MISMATCH",
        "Quote belongs to another wallet",
        409,
      );
    return q;
  }
  find(request: string, binding: string) {
    const row = this.db
      .prepare("SELECT * FROM intents WHERE request=?")
      .get(request) as RecordRow | undefined;
    if (row && row.binding !== binding)
      throw new ApiError(
        "IDEMPOTENCY_CONFLICT",
        "Request ID already has different parameters",
        409,
      );
    return row;
  }
  async prepare(
    resource: string,
    requestId: string,
    params: unknown,
    build: () => Promise<unknown>,
    checkQuote?: () => void,
  ) {
    const request = hash([resource, requestId]),
      binding = hash(params);
    const existing = this.find(request, binding);
    if (existing) return existing;
    const pending = this.db
      .prepare(
        "SELECT id FROM intents WHERE resource=? AND signature IS NOT NULL AND status IN ('submitted','unknown')",
      )
      .get(resource);
    if (pending)
      throw new ApiError(
        "IDEMPOTENCY_CONFLICT",
        "Reconcile the previous intent",
        409,
      );
    const preview = await build();
    const payload = JSON.stringify(preview);
    const subject =
      this.db
        .prepare(
          "SELECT coalesce(json_extract(payload,'$.signer'),json_extract(payload,'$.publicIntent.wallet')) || '/' || coalesce(json_extract(payload,'$.market'),json_extract(payload,'$.publicIntent.marketId')) AS subject FROM (SELECT ? AS payload)",
        )
        .get(payload)?.subject ?? null;
    const id = randomUUID();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const winner = this.find(request, binding);
      if (winner) {
        this.db.exec("COMMIT");
        return winner;
      }
      checkQuote?.();
      if (
        this.db
          .prepare(
            "SELECT id FROM intents WHERE (resource=? OR subject=?) AND signature IS NOT NULL AND status IN ('submitted','unknown')",
          )
          .get(resource, subject)
      )
        throw new ApiError(
          "IDEMPOTENCY_CONFLICT",
          "Reconcile the previous intent",
          409,
        );
      this.db
        .prepare(
          "INSERT OR IGNORE INTO intents(id,binding,request,resource,payload,status,created,updated,subject) VALUES(?,?,?,?,?,'awaiting_signature',?,?,?)",
        )
        .run(
          id,
          binding,
          request,
          resource,
          payload,
          this.now(),
          this.now(),
          subject,
        );
      const result = this.find(request, binding);
      if (!result)
        throw new ApiError(
          "IDEMPOTENCY_CONFLICT",
          "Quote already bound to an intent",
          409,
        );
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  get(id: string) {
    const row = this.db.prepare("SELECT * FROM intents WHERE id=?").get(id) as
      | RecordRow
      | undefined;
    if (!row) throw new ApiError("NOT_FOUND", "Unknown intent", 404);
    return row;
  }
  reserve(id: string, sig: string) {
    const row = this.get(id);
    if (row.status !== "awaiting_signature")
      throw new ApiError(
        "IDEMPOTENCY_CONFLICT",
        "Intent already submitted; reconcile it",
        409,
      );
    const result = this.db
      .prepare(
        "UPDATE OR IGNORE intents SET signature=?,status='unknown',updated=?,lease=? WHERE id=? AND status='awaiting_signature' AND signature IS NULL AND NOT EXISTS (SELECT 1 FROM intents other WHERE other.subject=intents.subject AND other.signature IS NOT NULL AND other.status IN ('submitted','unknown'))",
      )
      .run(sig, this.now(), this.now() + 60000, id);
    if (result.changes !== 1)
      throw new ApiError(
        "IDEMPOTENCY_CONFLICT",
        "Another submission is pending",
        409,
      );
  }
  retryLease(id: string, sig: string) {
    return (
      this.db
        .prepare(
          "UPDATE intents SET lease=?,evidence=json_remove(evidence,'$.retry') WHERE id=? AND signature=? AND status IN ('submitted','unknown') AND lease<=? AND json_extract(evidence,'$.retry')=1 AND json_extract(evidence,'$.chainConfirmation') IS NULL",
        )
        .run(this.now() + 60000, id, sig, this.now()).changes === 1
    );
  }
  allowRetry(snapshot: RecordRow) {
    const evidence = JSON.parse(snapshot.evidence ?? "{}");
    this.db
      .prepare(
        "UPDATE intents SET evidence=?,updated=? WHERE id=? AND signature=? AND status='unknown' AND evidence IS ? AND json_extract(evidence,'$.chainConfirmation') IS NULL AND json_extract(evidence,'$.reconciliation') IS NOT 'mismatch'",
      )
      .run(
        JSON.stringify({ ...evidence, retry: true }),
        this.now(),
        snapshot.id,
        snapshot.signature,
        snapshot.evidence,
      );
  }
  finishAttempt(id: string) {
    this.db
      .prepare("UPDATE intents SET lease=MIN(lease,?) WHERE id=?")
      .run(this.now() + 1000, id);
  }
  bySignature(sig: string) {
    const row = this.db
      .prepare("SELECT id FROM intents WHERE signature=?")
      .get(sig);
    if (!row) throw new ApiError("NOT_FOUND", "Unknown transaction", 404);
    return this.get(String(row.id));
  }
  expireUnsigned(id: string, proof: unknown) {
    this.db
      .prepare(
        "UPDATE intents SET status=?,evidence=?,updated=? WHERE id=? AND signature IS NULL AND status IN ('awaiting_signature','unknown')",
      )
      .run(
        proof ? "expired" : "unknown",
        JSON.stringify({
          proof,
          reconciliation: proof ? "verified" : "unavailable",
        }),
        this.now(),
        id,
      );
  }
  observed(id: string, status: TxStatus, evidence: Record<string, unknown>) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.get(id),
        prior = JSON.parse(row.evidence ?? "{}");
      const rank = (s: unknown) =>
        ["processed", "confirmed", "finalized"].indexOf(String(s));
      // Ignore late, weaker polls. Terminal writes use a compare-and-set as well.
      if (rank(evidence.chainConfirmation) >= rank(prior.chainConfirmation)) {
        this.db
          .prepare(
            "UPDATE intents SET status=?,evidence=?,updated=? WHERE id=? AND status IN ('submitted','unknown')",
          )
          .run(status, JSON.stringify(evidence), this.now(), id);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  verifiedResolution(market: string) {
    return this.db
      .prepare(
        "SELECT signature, payload FROM intents WHERE status='confirmed' AND json_extract(payload,'$.operation')='resolve' AND json_extract(payload,'$.market')=? LIMIT 1",
      )
      .get(market);
  }
  close() {
    this.db.close();
  }
}
