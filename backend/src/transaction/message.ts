import { createHash } from "node:crypto";
import { PACKET_DATA_SIZE, Transaction } from "@solana/web3.js";
import { utils } from "@anchor-lang/core";
import type { UnsignedTransaction } from "../api/contracts";
import { ApiError } from "../api/errors";
const mismatch = () =>
  new ApiError(
    "INTENT_MISMATCH",
    "Message does not match the approved intent",
    409,
  );
export function messageDigest(tx: Transaction) {
  return createHash("sha256").update(tx.serializeMessage()).digest("hex");
}
export function decode(bytes: string) {
  try {
    const raw = Buffer.from(bytes, "base64");
    if (
      !raw.length ||
      raw.length > PACKET_DATA_SIZE ||
      raw.toString("base64") !== bytes
    )
      throw mismatch();
    const tx = Transaction.from(raw);
    if (
      !tx
        .serialize({ requireAllSignatures: false, verifySignatures: false })
        .equals(raw)
    )
      throw mismatch();
    return tx;
  } catch {
    throw mismatch();
  }
}
export function unsigned(wire: UnsignedTransaction, wallet: string) {
  if (wire.format !== "legacy")
    throw new ApiError(
      "UNSUPPORTED",
      "Address lookup table verification unavailable",
      409,
    );
  const tx = decode(wire.transactionBase64);
  if (
    wire.network !== "devnet" ||
    wire.feePayer !== wallet ||
    wire.requiredSigners.length !== 1 ||
    wire.requiredSigners[0] !== wallet ||
    tx.feePayer?.toBase58() !== wallet ||
    tx.recentBlockhash !== wire.blockhash ||
    tx.signatures.length !== 1 ||
    tx.signature !== null ||
    !tx.instructions.length
  )
    throw mismatch();
  return tx;
}
export function signed(
  bytes: string,
  wire: UnsignedTransaction,
  wallet: string,
  digest: string,
) {
  const expected = unsigned(wire, wallet),
    tx = decode(bytes);
  if (
    !tx.serializeMessage().equals(expected.serializeMessage()) ||
    messageDigest(tx) !== digest ||
    !tx.signature ||
    !tx.verifySignatures()
  )
    throw mismatch();
  return utils.bytes.bs58.encode(tx.signature);
}
