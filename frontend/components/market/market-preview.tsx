import { ArrowDownUp, ChartNoAxesCombined, ChevronDown, CircleHelp, Layers3, LockKeyhole, Radio } from "lucide-react";
import type { z } from "zod";
import type { Mode, PerpMarket, PredictionMarket, oracleSchema } from "@/lib/api/contract";
import type { MarketTab } from "@/lib/config";
import { formatUsd } from "@/lib/money/scenario";

type Props = {
  tab: MarketTab;
  mode: Mode;
  market: PerpMarket | null;
  prediction: PredictionMarket | null;
  oracle: z.infer<typeof oracleSchema> | null;
  quoteDisabled: boolean;
};

function time(value: string | null | undefined) {
  return value ? value.replace("T", " ").replace("Z", " UTC") : "Unavailable";
}

export function MarketPreview({ tab, mode, market, prediction, oracle, quoteDisabled }: Props) {
  const isPerp = tab === "perp";
  const isMock = mode === "mock";
  const isUnavailable = isPerp ? quoteDisabled : !prediction;
  const Icon = isPerp ? ChartNoAxesCombined : Layers3;

  return (
    <section className="panel market-panel" aria-labelledby="market-title" key={tab}>
      <div className="panel-intro market-intro">
        <div className="panel-mark"><Icon size={19} aria-hidden="true" /></div>
        <div><h2 id="market-title">{isPerp ? "H100 Perp" : "H100 YES/NO"}</h2><p>{isPerp ? "Perpetual market" : "Prediction market through PREDICT"}</p></div>
        <span className="soft-label market-badge">{isMock ? "Mock" : "Unavailable"}</span>
      </div>

      <div className="market-read">
        {isPerp ? (
          <>
            <span className="market-read-title"><Radio size={15} aria-hidden="true" /> Market reference price</span>
            <strong className="market-number">{formatUsd(oracle?.price ?? null, { fixed: true })}</strong>
            {oracle?.price && <span className="market-unit"> / GPU hour</span>}
            <p>This index (sometimes called an oracle price) tracks the H100 market. Your provider sets your rental price.</p>
          </>
        ) : (
          <>
            <span className="market-read-title"><Radio size={15} aria-hidden="true" /> H100 SXM · {prediction ? "Mock observation" : "Unavailable"}</span>
            <h3 className="prediction-question">{prediction?.question ?? "Market terms unavailable"}</h3>
            <p>{prediction?.rules ?? "Market rules will appear when verified data is available."}</p>
          </>
        )}
      </div>

      {isUnavailable && <p className="market-warning"><CircleHelp size={16} /> {(isPerp ? market?.reason : null) ?? "Market data is unavailable."}</p>}

      <div className="trade-preview">
        <h3><ArrowDownUp size={16} aria-hidden="true" />{isPerp ? "Order preview" : "Purchase preview"}</h3>
        <div className="preview-options" aria-label="Unavailable example sides">
          <button type="button" disabled>{isPerp ? "Long" : "YES"}</button>
          <button type="button" disabled>{isPerp ? "Short" : "NO"}</button>
        </div>
        <p>{isPerp ? "Long follows a rising reference price. Short is unsupported in this session." : "A winning token pays a fixed amount after resolution. This fixture uses test liquidity; odds are unavailable."}</p>
        <button type="button" className="blocked-button" disabled><LockKeyhole size={15} aria-hidden="true" /> Quote unavailable</button>
        <p className="execution-status">Quoting and execution are outside this F1 build.</p>
      </div>

      <details className="market-details">
        <summary>Market details <ChevronDown size={16} aria-hidden="true" /></summary>
        <dl>
          <dt>Data source</dt><dd>{isMock ? "Deterministic mock fixture" : "Unavailable"}</dd>
          <dt>Program ID</dt><dd>{(isPerp ? market?.programId : prediction?.programId) ?? "Unavailable"}</dd>
          <dt>Market address</dt><dd>{(isPerp ? market?.marketAddress : prediction?.address) ?? "Unavailable"}</dd>
          {isPerp ? <>
            <dt>Observed at</dt><dd>{time(oracle?.observedAt)}</dd>
            <dt>Collateral mint</dt><dd>{market?.collateralMint ?? "Unavailable"}</dd>
            <dt>Collateral decimals</dt><dd>{market?.collateralDecimals ?? "Unavailable"}</dd>
            <dt>Margin model</dt><dd>{market?.marginModel ?? "Unavailable"}</dd>
            <dt>Registry linkage</dt><dd>Unverified</dd>
          </> : <>
            <dt>Observation start</dt><dd>{time(prediction?.observationStart)}</dd>
            <dt>Observation end</dt><dd>{time(prediction?.observationEnd)}</dd>
            <dt>End time</dt><dd>{time(prediction?.endTs)}</dd>
            <dt>Dataset / state</dt><dd>{prediction ? prediction.datasetId + " / " + prediction.state.replaceAll("_", " ") : "Unavailable"}</dd>
            <dt>Collateral</dt><dd>{prediction ? "mUSDC test tokens" : "Unavailable"}</dd>
            <dt>Resolver / outcome</dt><dd>{(prediction?.resolver ?? "Unavailable") + " / " + (prediction?.outcome ?? "Unresolved")}</dd>
          </>}
        </dl>
      </details>
    </section>
  );
}
