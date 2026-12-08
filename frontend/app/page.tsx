import { Dashboard } from "@/components/layout/dashboard";
import { createClient } from "@/lib/api/client";
import { demoVariant, readConfig } from "@/lib/config";
import { exampleInputs, toHedgeRequest } from "@/lib/money/scenario";

type Search = { tab?: string | string[]; scenario?: string | string[] };

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const config = readConfig();
  const params = await searchParams;
  const variant = config.mode === "mock" ? demoVariant(params.scenario) : "example";
  const initialTab = params.tab === "prediction" || params.tab === "perp" ? params.tab : config.defaultTab;
  const api = createClient(config.mode, variant);
  const reads = config.mode === "mock"
    ? await Promise.all([api.capabilities(), api.market(), api.oracle(), api.predictions(), api.calculate(toHedgeRequest(exampleInputs))])
    : null;

  return (
    <Dashboard
      mode={config.mode}
      variant={variant}
      initialTab={initialTab}
      capabilities={reads?.[0] ?? null}
      market={reads?.[1] ?? null}
      oracle={reads?.[2] ?? null}
      prediction={reads?.[3][0] ?? null}
      initialResult={reads?.[4] ?? null}
    />
  );
}
