import { createHash } from "node:crypto";
import { z } from "zod";
import { address } from "../api/contracts";
import { deriveMarketPda } from "@pm-amm/sdk";
import { PublicKey } from "@solana/web3.js";
import { manifest } from "./manifest";
export const question =
  "Will the average H100 SXM rental price during the specified observation period exceed USD 3.80 per GPU-hour?";
export const syntheticSamples = [
  { offsetSeconds: 60, priceAtoms: "3700000" },
  { offsetSeconds: 120, priceAtoms: "3900000" },
  { offsetSeconds: 180, priceAtoms: "4100000" },
] as const;
export const threshold = 3800000n;
export const utc = (seconds: number) => new Date(seconds * 1000).toISOString();
export function hash(data: unknown) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}
export function expiry(now: number, end: number) {
  if (
    !Number.isSafeInteger(end) ||
    end - now <= 300 ||
    end - now > 50 * 365 * 86400
  )
    throw Error(
      "Expiry must exceed chain time by 300 seconds and be within the venue maximum of 50 years",
    );
}
const sample = z.strictObject({
  timestamp: z.iso.datetime(),
  priceAtoms: z.string().regex(/^[1-9]\d{0,17}$/),
});
export const specSchema = z.strictObject({
  version: z.literal(1),
  network: z.literal("devnet"),
  question: z.literal(question),
  source: z.literal("Lotnox synthetic H100 SXM demo v1"),
  unit: z.literal("USD/GPU_HOUR"),
  scale: z.literal(6),
  thresholdAtoms: z.literal("3800000"),
  rule: z.literal(
    "YES iff sum > threshold × count; equality is NO; missing or duplicate samples block resolution",
  ),
  resolver: address,
  demoCollateralMint: address
    .refine((mint) => mint !== manifest.collateralMint)
    .optional(),
  observationStart: z.iso.datetime(),
  observationEnd: z.iso.datetime(),
  endTs: z.iso.datetime(),
  required: z.array(z.iso.datetime()).min(1),
  observations: z.array(sample),
  datasetHash: z.string().regex(/^[a-f0-9]{64}$/),
});
export type Spec = z.infer<typeof specSchema>;
export function evaluate(
  required: string[],
  observations: Spec["observations"],
  expectedHash: string,
) {
  if (hash(observations) !== expectedHash) throw Error("Dataset hash mismatch");
  if (
    !required.length ||
    new Set(required).size !== required.length ||
    observations.length !== required.length ||
    observations.some((v, i) => v.timestamp !== required[i])
  )
    throw Error("Missing, duplicate or unordered observations");
  const sum = observations.reduce(
      (v, s) => v + BigInt(sample.parse(s).priceAtoms),
      0n,
    ),
    count = BigInt(required.length);
  return {
    sumAtoms: sum.toString(),
    count: count.toString(),
    thresholdTimesCount: (threshold * count).toString(),
    average: {
      atoms: (sum / count).toString(),
      scale: 6,
      unit: "USD/GPU_HOUR",
    },
    outcome: sum > threshold * count ? ("YES" as const) : ("NO" as const),
  };
}
export function freeze(
  now: number,
  resolver: string,
  duration = 600,
  demoCollateralMint?: string,
): Spec {
  expiry(now, now + duration);
  const observations = syntheticSamples.map((s) => ({
      timestamp: utc(now + s.offsetSeconds),
      priceAtoms: s.priceAtoms,
    })),
    required = observations.map((s) => s.timestamp);
  return specSchema.parse({
    version: 1,
    network: "devnet",
    question,
    source: "Lotnox synthetic H100 SXM demo v1",
    unit: "USD/GPU_HOUR",
    scale: 6,
    thresholdAtoms: "3800000",
    rule: "YES iff sum > threshold × count; equality is NO; missing or duplicate samples block resolution",
    resolver,
    ...(demoCollateralMint ? { demoCollateralMint } : {}),
    observationStart: required[0],
    observationEnd: required[2],
    endTs: utc(now + duration),
    required,
    observations,
    datasetHash: hash(observations),
  });
}
export function identity(raw: Spec) {
  const spec = specSchema.parse(raw);
  evaluate(spec.required, spec.observations, spec.datasetHash);
  const times = spec.required.map((s) => Date.parse(s));
  if (
    spec.observationStart !== spec.required[0] ||
    spec.observationEnd !== spec.required.at(-1) ||
    times.some((t, i) => i > 0 && t <= times[i - 1]!) ||
    times.at(-1)! > Date.parse(spec.endTs)
  )
    throw Error("Invalid observation window");
  const digest = hash(spec),
    id = BigInt("0x" + digest.slice(0, 16)),
    name =
      "H100 SXM > 3.80 " + Buffer.from(digest, "hex").toString("base64url");
  return {
    id,
    name,
    digest,
    market: deriveMarketPda(new PublicKey(manifest.programId), id),
  };
}
export function resolve(
  spec: Spec,
  chainTime: number,
  authority: string,
  resolved: boolean,
) {
  if (authority !== spec.resolver) throw Error("Unauthorized resolver");
  if (resolved) throw Error("Market already resolved");
  if (chainTime * 1000 < Date.parse(spec.endTs))
    throw Error("Market still open");
  identity(spec);
  return evaluate(spec.required, spec.observations, spec.datasetHash);
}
