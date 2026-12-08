import { isAbsolute } from "node:path";
import { z } from "zod";
import { ModeSchema } from "../api/contracts";
function endpoint(host: string) {
  return z
    .string()
    .optional()
    .transform((v) => v || undefined)
    .refine((v) => {
      if (!v) return true;
      try {
        const url = new URL(v);
        return (
          url.protocol === "https:" &&
          url.host === host &&
          url.pathname === "/" &&
          !url.username &&
          !url.password &&
          !url.hash
        );
      } catch {
        return false;
      }
    }, "Invalid fixed Devnet upstream");
}
const schema = z.object({
  MODE: ModeSchema.default("mock"),
  NETWORK: z.literal("devnet").default("devnet"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  FRONTEND_ORIGIN: z
    .url()
    .default("http://localhost:3000")
    .refine(
      (v) => new URL(v).origin === v && /^https?:/.test(v),
      "Invalid frontend origin",
    ),
  PREDICTION_RUN_DIR: z
    .string()
    .min(1)
    .max(4096)
    .refine((v) => !v.includes("\0"), "Invalid run directory")
    .default(".lotnox/prediction"),
  ORBITFLARE_URL: endpoint("devnet.rpc.orbitflare.com"),
  HELIUS_URL: endpoint("devnet.helius-rpc.com"),
  PERP_ADAPTER_ENTRY: z
    .string()
    .optional()
    .transform((v) => v || undefined)
    .refine(
      (v) => !v || (isAbsolute(v) && !v.includes("\0")),
      "Expected an absolute adapter entry path",
    ),
});
export function config(env: NodeJS.ProcessEnv = process.env) {
  const result = schema.safeParse(env);
  if (!result.success)
    throw new Error(
      "Invalid environment fields: " +
        result.error.issues.map((i) => i.path.join(".")).join(", "),
    );
  return result.data;
}
export type Config = ReturnType<typeof config>;
