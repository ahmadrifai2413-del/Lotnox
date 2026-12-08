"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUpRight, ChartNoAxesCombined, CircleHelp, Cpu, Layers3, Radio, ShieldCheck, Signal } from "lucide-react";
import type { z } from "zod";
import { type Capabilities, type HedgeResult, type Mode, type PerpMarket, type PredictionMarket, type oracleSchema } from "@/lib/api/contract";
import { type MarketTab } from "@/lib/config";
import { formatUsd } from "@/lib/money/scenario";
import type { DemoVariant } from "@/mocks/market";
import { Calculator } from "@/components/calculator/calculator";
import Image from "next/image";
import { DemoWallet } from "./wallet";
import { MarketPreview } from "@/components/market/market-preview";

const tabs = [{ id: "perp", label: "H100 Perp" }, { id: "prediction", label: "H100 YES/NO" }] as const;

type Props = {
  mode: Mode;
  variant: DemoVariant;
  initialTab: MarketTab;
  capabilities: Capabilities | null;
  market: PerpMarket | null;
  oracle: z.infer<typeof oracleSchema> | null;
  prediction: PredictionMarket | null;
  initialResult: HedgeResult | null;
};

export function Dashboard({ mode, variant, initialTab, capabilities, market, oracle, prediction, initialResult }: Props) {
  const [tab, setTab] = useState(initialTab);
  const [preset, setPreset] = useState(0);
  const [step, setStep] = useState(0);
  const calcHeading = useRef<HTMLHeadingElement>(null);
  const tabRefs = useRef<Partial<Record<MarketTab, HTMLButtonElement | null>>>({});
  const inMock = mode === "mock";
  const feedLabel = !oracle?.price ? "Unavailable" : oracle.stale ? "Stale mock feed" : "Mock data";
  const quoteDisabled = !capabilities?.perp.long || oracle?.stale || !oracle?.price;

  function select(next: MarketTab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, current: MarketTab) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "perp" : event.key === "End" ? "prediction"
      : current === "perp" ? "prediction" : "perp";
    select(next);
    tabRefs.current[next]?.focus();
  }

  useEffect(() => {
    if (preset > 0) calcHeading.current?.focus();
  }, [preset]);

  function startExample() {
    setStep(0);
    setPreset((current) => current + 1);
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="wrap header-layout">
          <a href="#main" className="brand" aria-label="Compute Market home">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            <span>Compute<span className="brand-light"> Market</span></span>
          </a>
          <nav className="site-nav" aria-label="Workspace">
            <a href="#calculator">Simulator</a><a href="#markets">Markets</a><a href="#evidence-title">Activity</a>
          </nav>
          <div className="header-actions">
            <span className="network-status"><span className="indicator" />{inMock ? "Mock mode" : "Solana devnet"}</span>
            <DemoWallet mode={mode} />
          </div>
        </div>
      </header>

      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="wrap hero-layout">
            <div className="hero-content">
              <span className="simulation-label"><i aria-hidden="true" /> H100 / Bill simulation</span>
              <h1 id="hero-title">The price of<br /><em>compute.</em></h1>
              <p>What happens to my GPU bill if rental prices rise? Model your H100 costs and see how much a position could offset.</p>
              <div className="hero-actions">
                <button type="button" className="primary-button" onClick={startExample} disabled={!inMock}>
                  Try the 300-hour example <ArrowUpRight size={18} aria-hidden="true" />
                </button>
                <a href="#markets" className="text-button">Explore markets <ArrowDown size={14} aria-hidden="true" /></a>
              </div>
            </div>
            <figure className="hardware">
              <Image src="/h100-assembly.webp" width={1440} height={960} alt="Exploded illustration of a GPU module with a copper-orange die between its heat sink and circuit board" preload unoptimized />
              <figcaption><span>Fig. 01</span> GPU accelerator assembly</figcaption>
            </figure>
          </div>
        </section>
        <div className="market-strip" aria-label="Market data status"><div className="wrap strip-layout">
          <div className="market-strip-item"><Cpu size={17} /><span>Asset</span><strong>H100 SXM</strong></div>
          <div className="market-strip-item"><ChartNoAxesCombined size={17} /><span>Reference</span><strong>{formatUsd(oracle?.price ?? null, { fixed: true })}{oracle?.price && <small> / hr</small>}</strong></div>
          <div className="market-strip-item"><Radio size={17} /><span>Feed</span><strong>{feedLabel}</strong></div>
          <div className="market-strip-item"><Signal size={17} /><span>Solana RPC</span><strong>{inMock ? "Offline in mock" : "Unavailable"}</strong></div>
        </div></div>
        <div className="wrap dashboard">
        {mode === "devnet" && <div className="notice" role="status"><CircleHelp size={19} /> Devnet integration is unavailable in this F1 build. The session has no market or execution data.</div>}

        <div className="dashboard-grid">
          <Calculator key={preset} mode={mode} variant={variant} initialResult={initialResult}
            headingRef={calcHeading} step={step} setStep={setStep} />
          <div className="market-desk" id="markets">
          <div className="tabs" role="tablist" aria-label="H100 products">
            {tabs.map(({ id, label }) => (
              <button role="tab" type="button" id={id + "-tab"} key={id}
                aria-selected={tab === id} aria-controls="market-panel" tabIndex={tab === id ? 0 : -1}
                ref={(node) => { tabRefs.current[id] = node; }}
                onClick={() => select(id)} onKeyDown={(event) => onTabKey(event, id)}>
                {id === "perp" ? <ChartNoAxesCombined size={17} /> : <Layers3 size={17} />}{label}
              </button>
            ))}
          </div>
          <aside id="market-panel" role="tabpanel" aria-labelledby={tab + "-tab"} tabIndex={0}>
            <MarketPreview tab={tab} mode={mode} market={market} prediction={prediction} oracle={oracle} quoteDisabled={Boolean(quoteDisabled)} />
          </aside>
          </div>
        </div>

        <section className="evidence-panel" aria-labelledby="evidence-title">
          <ShieldCheck size={23} aria-hidden="true" />
          <div>
            <h2 id="evidence-title">Transaction evidence</h2>
            <p>{inMock ? "This session uses mock data. Real confirmed transactions will show a signature and verified position or balance change here." : "No verified transaction evidence is available in this phase."}</p>
          </div>
          <span className="soft-label">No records</span>
        </section>
        </div>
      </main>
      <footer className="wrap footer"><span>Compute Market</span><span>H100 rental bill simulation in USD</span></footer>
    </>
  );
}
