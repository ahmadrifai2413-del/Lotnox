import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { ApiError } from "../api/errors";
import { hash } from "../prediction/specification";
import type { Preview } from "../prediction/lifecycle";
import type { PredictionQuote, TxStatus } from "../api/contracts";
export type RecordRow = {
  id: string;
  binding: string;
  payload: string;
  signature: string | null;
  status: TxStatus;
  evidence: string | null;
};
export class PredictionStore {
  readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(
      `PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS quotes (id TEXT PRIMARY KEY, spec TEXT NOT NULL, data TEXT NOT NULL);CREATE TABLE IF NOT EXISTS intents (id TEXT PRIMARY KEY, binding TEXT NOT NULL, request TEXT NOT NULL UNIQUE, resource TEXT NOT NULL, payload TEXT NOT NULL, signature TEXT UNIQUE, status TEXT NOT NULL, evidence TEXT);CREATE UNIQUE INDEX IF NOT EXISTS pending ON intents(resource) WHERE status IN ('submitted','unknown');`,
    );
  }
  saveQuote(spec: string, q: PredictionQuote) {
    this.db
      .prepare("INSERT INTO quotes VALUES (?,?,?)")
      .run(q.quoteId, spec, JSON.stringify(q));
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
    build: () => Promise<Preview>,
  ) {
    const request = hash([resource, requestId]),
      binding = hash(params);
    const existing = this.find(request, binding);
    if (existing) return existing;
    const pending = this.db
      .prepare(
        "SELECT id FROM intents WHERE resource=? AND status IN ('submitted','unknown')",
      )
      .get(resource);
    if (pending)
      throw new ApiError(
        "IDEMPOTENCY_CONFLICT",
        "Reconcile the previous intent",
        409,
      );
    const preview = await build();
    const id = randomUUID();
    this.db
      .prepare(
        "INSERT INTO intents(id,binding,request,resource,payload,status) VALUES(?,?,?,?,?,'awaiting_signature') ON CONFLICT(request) DO NOTHING",
      )
      .run(id, binding, request, resource, JSON.stringify(preview));
    return this.find(request, binding)!;
  }
  get(id: string) {
    const row = this.db.prepare("SELECT * FROM intents WHERE id=?").get(id) as
      | RecordRow
      | undefined;
    if (!row) throw new ApiError("NOT_FOUND", "Unknown prediction intent", 404);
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
        "UPDATE intents SET signature=?,status='unknown' WHERE id=? AND status='awaiting_signature' AND signature IS NULL",
      )
      .run(sig, id);
    if (result.changes !== 1) throw Error("Concurrent submission");
  }
  observed(id: string, status: TxStatus, evidence: unknown) {
    this.db
      .prepare(
        "UPDATE intents SET status=?,evidence=? WHERE id=? AND status IN ('submitted','unknown')",
      )
      .run(status, JSON.stringify(evidence), id);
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
