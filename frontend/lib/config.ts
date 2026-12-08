import { modeSchema } from "@/lib/api/contract";
import type { DemoVariant } from "@/mocks/market";

export type MarketTab = "perp" | "prediction";

export function readConfig() {
  const mode = modeSchema.parse(process.env.NEXT_PUBLIC_APP_MODE ?? "mock");
  const defaultTab: MarketTab = process.env.NEXT_PUBLIC_DEFAULT_MARKET_TAB === "prediction" ? "prediction" : "perp";
  return { mode, defaultTab };
}

export function demoVariant(value: string | string[] | undefined): DemoVariant {
  return value === "stale" || value === "missing" || value === "perp-blocked" ? value : "example";
}
