'use client';

import Image from 'next/image';
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { calculateScenario, formatWireUsd, type DashboardSnapshot } from '../../lib/api/client';
import type { HedgeResult, PredictionMarket } from '../../lib/api/schemas';
import { example, type NumericField, type Scenario } from '../../lib/simulation';
import { Brand } from '../brand';
import { Icon } from '../icons';
import { RateChart, formatRate } from '../rate-chart';
import { ScenarioField } from '../scenario-field';
import { DashboardCalculator, DashboardResults } from './calculator';
import { PhantomWallet } from './phantom-wallet';
import { DashboardWallet } from './wallet';

const dashboardTabs = [
  { id: 'overview', label: 'Overview', icon: 'overview' },
  { id: 'perp', label: 'H100 Perp', icon: 'trend' },
  { id: 'prediction', label: 'H100 YES/NO', icon: 'scale' },
] as const;
type DashboardTab = typeof dashboardTabs[number]['id'];
type WorkspaceSection = 'calculator' | 'positions';
type Navigate = (event: MouseEvent<HTMLAnchorElement>, tab: DashboardTab, section?: WorkspaceSection) => void;

const utcDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function currentTab(): DashboardTab {
  const tab = new URLSearchParams(window.location.search).get('tab');
  return tab === 'perp' || tab === 'prediction' ? tab : 'overview';
}

function dashboardHref(tab: DashboardTab, section?: WorkspaceSection) {
  const query = tab === 'overview' ? '' : `?tab=${tab}`;
  return `./${query}${section ? `#${section}` : ''}`;
}

function showWorkspaceSection(section: WorkspaceSection) {
  const target = document.getElementById(section);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: 'start' });
}

function MarketSummary({ data, market }: { data: DashboardSnapshot; market: PredictionMarket | undefined }) {
  const { oracle, capabilities } = data;
  const observedAt = market?.observationStart ?? oracle.observedAt;
  const status = market
    ? (capabilities.prediction.availability === 'blocked' ? 'Blocked' : 'Mock market')
    : (oracle.stale ? 'Stale' : capabilities.perp.availability === 'blocked' ? 'Blocked' : 'Mock oracle');

  return (
    <dl className="dashboard-market-summary" aria-label="Market snapshot">
      <div>
        <dt>{market ? 'Price threshold' : 'Reference price'}</dt>
        <dd className="dashboard-market-price">{formatWireUsd(market?.threshold ?? oracle.price)} <small> / GPU-hour</small></dd>
      </div>
      <div>
        <dt>{market ? 'Observation start' : 'Oracle snapshot'}</dt>
        <dd>{observedAt ? <time dateTime={observedAt}>{utcDate.format(new Date(observedAt))} UTC</time> : 'Unavailable'}</dd>
      </div>
      <div>
        <dt>{market ? 'Market status' : 'Price source'}</dt>
        <dd className="dashboard-status-label"><i aria-hidden="true" />{status}</dd>
      </div>
      <div>
        <dt>Collateral</dt>
        <dd>{market ? 'Test mUSDC' : data.market.collateralMint ?? 'Unavailable'}</dd>
      </div>
    </dl>
  );
}

function PredictionPreview({ market }: { market: PredictionMarket | undefined }) {
  return (
    <section className="dashboard-panel dashboard-prediction" aria-labelledby="prediction-market-title">
      <header className="dashboard-panel-heading">
        <div><h2 id="prediction-market-title">Prediction market</h2><p>H100 SXM reference index</p></div>
        <span className="dashboard-tag">Illustrative</span>
      </header>
      {market ? <>
        <div className="dashboard-prediction-question">
          <h3>{market.question}</h3>
          <p>{market.rules}</p>
        </div>
        <dl className="dashboard-prediction-facts">
          <div><dt>Observation ends</dt><dd>{utcDate.format(new Date(market.observationEnd))} UTC</dd></div>
          <div><dt>Dataset</dt><dd>{market.datasetId}</dd></div>
          <div><dt>Resolution</dt><dd>{market.outcome ?? 'Pending in fixture'}</dd></div>
        </dl>
      </> : <p className="dashboard-empty">Prediction data is unavailable.</p>}
    </section>
  );
}

function DashboardActions({ connected, onNavigate, onOpenWallet, demoHref }: {
  connected: boolean;
  onNavigate: Navigate;
  onOpenWallet?: () => void;
  demoHref?: string;
}) {
  return (
    <section className="dashboard-next" aria-labelledby="dashboard-next-title">
      <h2 id="dashboard-next-title">Explore Lotnox</h2>
      <div className="dashboard-actions" data-card-count={onOpenWallet || demoHref ? 3 : 2}>
        <article className="dashboard-action-card">
          <Image className="dashboard-action-art" src="/dashboard/bill.webp" alt="" width={576} height={438} unoptimized />
          <div className="dashboard-action-copy">
            <h3>Adjust rental assumptions</h3>
            <p>Change rental rates, hedge exposure, and fees.</p>
            <a className="button dashboard-secondary" href={dashboardHref('perp', 'calculator')}
              onClick={(event) => onNavigate(event, 'perp', 'calculator')}>Edit assumptions <Icon name="arrow" /></a>
          </div>
        </article>
        <article className="dashboard-action-card">
          <Image className="dashboard-action-art" src="/dashboard/market.webp" alt="" width={576} height={438} unoptimized />
          <div className="dashboard-action-copy">
            <h3>Explore H100 markets</h3>
            <p>Explore H100 perpetual and prediction markets.</p>
            <a className="button dashboard-secondary" href={dashboardHref('perp')}
              onClick={(event) => onNavigate(event, 'perp')}>View H100 Perp <Icon name="arrow" /></a>
          </div>
        </article>
        {(onOpenWallet || demoHref) && <article className="dashboard-action-card">
          <Image className="dashboard-action-art" src="/dashboard/wallet.webp" alt="" width={576} height={438} unoptimized />
          <div className="dashboard-action-copy">
            <h3>Try the demo wallet</h3>
            <p>Preview wallet access with a sample account.</p>
            {onOpenWallet ? (
              <button className="button dashboard-secondary" type="button" aria-haspopup="dialog" onClick={onOpenWallet}>
                {connected ? 'Manage demo wallet' : 'Open demo wallet'} <Icon name="arrow" />
              </button>
            ) : <a className="button dashboard-secondary" href={demoHref}>Open demo dashboard <Icon name="arrow" /></a>}
          </div>
        </article>}
      </div>
    </section>
  );
}

function OverviewSimulation({ scenario, errors, result, completed, revision, onChange, onReset, onRun, onNavigate }: {
  scenario: Scenario;
  errors: Partial<Record<NumericField, string>>;
  result: HedgeResult | null;
  completed: boolean;
  revision: number;
  onChange: (field: NumericField, value: string) => void;
  onReset: () => void;
  onRun: () => void;
  onNavigate: Navigate;
}) {
  const report = useRef<HTMLElement>(null);
  const focusReport = useRef(false);
  const ratePair = (initial: 'providerStart' | 'indexStart', end: 'providerEnd' | 'indexEnd') =>
    errors[initial] || errors[end] ? 'Check rates' : `${formatRate(Number(scenario[initial]))} → ${formatRate(Number(scenario[end]))}`;

  useEffect(() => {
    if (completed && focusReport.current) {
      report.current?.focus({ preventScroll: true });
      report.current?.scrollIntoView({ block: 'nearest' });
      focusReport.current = false;
    }
  }, [completed, revision]);

  function runSimulation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!result) {
      event.currentTarget.querySelector<HTMLElement>('[aria-invalid="true"], .dashboard-starter-error a')?.focus();
      return;
    }
    focusReport.current = true;
    onRun();
  }

  return (
    <div className="dashboard-overview-hero">
      <header className="dashboard-overview-title">
        <h1>Model your H100 bill</h1>
        <p>See how rental rates and a hypothetical hedge could change your bill.</p>
      </header>
      <form className="dashboard-starter" aria-label="Quick H100 simulation" onSubmit={runSimulation}>
        <div className="dashboard-starter-controls">
          <ScenarioField field="hours" label="Rental usage" unit="GPU-hours" value={scenario.hours}
            error={errors.hours} onChange={onChange} />
          <div className="dashboard-starter-actions">
            <button className="button dashboard-starter-preset" type="button" onClick={onReset}>Use 300h example</button>
            <button className="button dashboard-primary dashboard-run" type="submit">Run simulation <Icon name="arrow" /></button>
          </div>
        </div>
        <dl className="dashboard-starter-assumptions" aria-label="Scenario assumptions">
          <div><dt>Provider rate</dt><dd>{ratePair('providerStart', 'providerEnd')}</dd></div>
          <div><dt>H100 reference</dt><dd>{ratePair('indexStart', 'indexEnd')}</dd></div>
          <div><dt>Simulated hedge</dt><dd>{scenario.side === 'short' ? 'Short' : 'Long'} · {errors.exposure ? 'Check exposure' : `${scenario.exposure} GPU-hours`}</dd></div>
        </dl>
        {!result && !errors.hours && (
          <p className="dashboard-starter-error">Some assumptions need attention.{' '}
            <a href={dashboardHref('perp', 'calculator')} onClick={(event) => onNavigate(event, 'perp', 'calculator')}>Review calculator inputs</a>
          </p>
        )}
      </form>

      {completed && result && (
        <section className="dashboard-panel dashboard-overview-result" ref={report} tabIndex={-1}
          aria-labelledby="dashboard-simulation-result">
          <header className="dashboard-panel-heading">
            <div><h2 id="dashboard-simulation-result">Simulation result</h2>
              <p>{scenario.hours} GPU-hours · {formatWireUsd(result.initialBill)} → {formatWireUsd(result.scenarioBill)} rental bill</p>
            </div>
            <span className="dashboard-tag">Illustrative</span>
          </header>
          <DashboardResults result={result} />
          <details className="dashboard-comparison">
            <summary>View price comparison <Icon name="chevron" /></summary>
            <div className="dashboard-chart"><RateChart scenario={scenario} ready revision={revision} showRates /></div>
          </details>
        </section>
      )}
    </div>
  );
}

function TradingPreview({ prediction, connected, shortAvailable }: { prediction: boolean; connected: boolean; shortAvailable: boolean }) {
  return (
    <div className="dashboard-column">
      <section className="dashboard-panel dashboard-order" aria-labelledby="dashboard-order-title">
        <header className="dashboard-panel-heading">
          <div>
            <h2 id="dashboard-order-title">{prediction ? 'Outcome ticket' : 'Order ticket'}</h2>
            <p>{prediction ? 'H100 YES/NO' : 'H100 perpetual'}</p>
          </div>
          <span className="dashboard-tag dashboard-tag-amber">Preview</span>
        </header>
        <div className="dashboard-order-content">
          <div className="dashboard-directions">
            <span>{prediction ? 'YES' : 'Long'} <Icon name={prediction ? 'check' : 'trend'} /></span>
            <span>{prediction ? 'NO' : 'Short'}{!prediction && !shortAvailable && <small>Unavailable</small>}</span>
          </div>
          <dl className="dashboard-order-details">
            <div><dt>Account</dt><dd>{connected ? 'Demo wallet' : 'Disconnected'}</dd></div>
            <div><dt>{prediction ? 'Settlement token' : 'Order size'}</dt><dd>{prediction ? 'Test mUSDC' : 'Unavailable'}</dd></div>
          </dl>
          <button className="button dashboard-disabled" type="button" disabled>
            {prediction ? 'Review purchase' : 'Review order'} <Icon name="arrow" />
          </button>
          <p className="dashboard-order-note"><Icon name="info" /> Trading is disabled in mock mode.</p>
        </div>
      </section>

      <section className="dashboard-panel dashboard-positions" id="positions" tabIndex={-1} aria-labelledby="dashboard-positions-title">
        <header className="dashboard-panel-heading"><h2 id="dashboard-positions-title">Positions</h2></header>
        <div className="dashboard-position-state">
          <span className="dashboard-empty-icon"><Icon name="layers" /></span>
          <div>
            <strong>{connected ? 'No demo positions' : 'Wallet disconnected'}</strong>
            <p>{connected ? 'This demo account has no open positions.' : 'Connect the demo wallet to view its positions.'}</p>
          </div>
        </div>
      </section>
    </div>
  );
}

export function Dashboard({ data, demoHref }: { data?: DashboardSnapshot; demoHref?: string }) {
  const [tab, setTab] = useState<DashboardTab>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [connected, setConnected] = useState(false);
  const [scenario, setScenario] = useState<Scenario>(example);
  const [completedScenario, setCompletedScenario] = useState<Scenario | null>(null);
  const [revision, setRevision] = useState(0);
  const walletDialog = useRef<HTMLDialogElement>(null);
  const { errors, result } = useMemo(() => calculateScenario(scenario), [scenario]);
  const isOverview = tab === 'overview';
  const isPrediction = tab === 'prediction';
  const activeMarket = isPrediction ? 'prediction' : 'perp';
  const predictionMarket = data?.predictions[0];
  const sidebarAction = sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar';

  useEffect(() => {
    const syncTab = () => setTab(currentTab());
    syncTab();
    window.addEventListener('popstate', syncTab);
    return () => window.removeEventListener('popstate', syncTab);
  }, []);

  useEffect(() => {
    if (tab !== 'overview') {
      const hash = window.location.hash;
      if (hash === '#calculator') showWorkspaceSection('calculator');
      if (hash === '#positions') showWorkspaceSection('positions');
    }
  }, [tab]);

  function selectTab(event: MouseEvent<HTMLAnchorElement>, id: DashboardTab, section?: WorkspaceSection) {
    if (event.button || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    const href = new URL(dashboardHref(id, section), window.location.href).href;
    if (href !== window.location.href) {
      window.history.pushState(null, '', href);
    }
    setTab(id);
    if (!section) window.scrollTo({ top: 0, behavior: 'instant' });
    else if (id === tab) showWorkspaceSection(section);
  }

  function changeScenario(field: NumericField | 'side', value: string) {
    if (field === 'side') {
      setScenario((input) => ({ ...input, side: value === 'short' ? 'short' : 'long' }));
    } else {
      setScenario((input) => ({ ...input, [field]: value }));
    }
  }

  function resetScenario() {
    setScenario(example);
    setCompletedScenario(null);
    setRevision((value) => value + 1);
  }

  function runScenario() {
    setCompletedScenario(scenario);
    setRevision((value) => value + 1);
  }

  return (
    <div className="dashboard-shell" data-sidebar={sidebarCollapsed ? 'collapsed' : 'expanded'}>
      <a className="skip-link" href="#dashboard-main">Skip to content</a>
      <aside className="dashboard-sidebar">
        <div className="dashboard-sidebar-brand">
          <Brand />
          <button className="dashboard-sidebar-toggle" type="button" aria-label={sidebarAction} title={sidebarAction}
            aria-expanded={!sidebarCollapsed} aria-controls="dashboard-navigation"
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}>
            <Icon name="sidebar" />
          </button>
        </div>
        <div className="dashboard-sidebar-links" id="dashboard-navigation">
          <nav className="dashboard-nav" aria-label="Dashboard navigation">
            {dashboardTabs.map(({ id, label, icon }) => (
              <a className="dashboard-rail-link" key={id} href={dashboardHref(id)} onClick={(event) => selectTab(event, id)}
                aria-label={label} aria-current={id === tab ? 'page' : undefined}>
                <Icon name={icon} /><span className="dashboard-rail-label" aria-hidden="true">{label}</span>
              </a>
            ))}
            <a className="dashboard-rail-link" href={dashboardHref(activeMarket, 'calculator')} aria-label="Bill calculator"
              onClick={(event) => selectTab(event, activeMarket, 'calculator')}>
              <Icon name="sliders" /><span className="dashboard-rail-label" aria-hidden="true">Bill calculator</span>
            </a>
            <a className="dashboard-rail-link" href={dashboardHref(activeMarket, 'positions')} aria-label="Positions"
              onClick={(event) => selectTab(event, activeMarket, 'positions')}>
              <Icon name="layers" /><span className="dashboard-rail-label" aria-hidden="true">Positions</span>
            </a>
          </nav>
          <a className="dashboard-rail-link dashboard-home-link" href="/" aria-label="Back to homepage">
            <Icon name="back" /><span className="dashboard-rail-label" aria-hidden="true">Back to homepage</span>
          </a>
        </div>
      </aside>

      <div className="dashboard-workspace">
        <header className="dashboard-toolbar">
          <span className="dashboard-connection"><span aria-hidden="true" />
            {data ? (data.health.status === 'ready' && data.capabilities.rpc === 'blocked' ? 'Mock mode · Devnet' : 'Mock service unavailable') : 'Solana Devnet'}
          </span>
          {data ? <DashboardWallet connected={connected} onChange={setConnected} dialog={walletDialog} /> : <PhantomWallet />}
        </header>

        <main id="dashboard-main" className="dashboard-main" tabIndex={-1}>
          <div className={isOverview ? 'dashboard-content dashboard-overview' : 'dashboard-content'}>
            {isOverview ? <>
              <OverviewSimulation scenario={scenario} errors={errors} result={result}
                completed={completedScenario === scenario} revision={revision} onChange={changeScenario}
                onRun={runScenario} onReset={resetScenario} onNavigate={selectTab} />
              <DashboardActions connected={connected} onNavigate={selectTab}
                onOpenWallet={data ? () => walletDialog.current?.showModal() : undefined} demoHref={demoHref} />
            </> : <>
              <header className="dashboard-title">
                <h1>{isPrediction ? 'H100 YES/NO' : 'H100 Perpetual'}</h1>
                <p>{isPrediction ? 'Fixed outcomes on the H100 reference price.' : 'H100 SXM rental prices and bill simulation.'}</p>
              </header>

              {data && (!isPrediction || predictionMarket) && <MarketSummary data={data} market={isPrediction ? predictionMarket : undefined} />}

              <div className="dashboard-grid">
                <div className="dashboard-column">
                  {isPrediction && data ? <PredictionPreview market={predictionMarket} /> : !isPrediction && (
                    <section className="dashboard-panel dashboard-price-panel" aria-labelledby="dashboard-price-title">
                      <DashboardResults result={result} />
                      <header className="dashboard-panel-heading">
                        <h2 id="dashboard-price-title">Rental price scenario</h2>
                        <span className="dashboard-tag">Illustrative</span>
                      </header>
                      <div className="dashboard-chart"><RateChart scenario={scenario} ready={result !== null} revision={revision} showRates /></div>
                    </section>
                  )}
                  <DashboardCalculator scenario={scenario} errors={errors} result={result} onChange={changeScenario}
                    onReset={resetScenario} showResults={isPrediction} />
                </div>
                {data ? <TradingPreview prediction={isPrediction} connected={connected} shortAvailable={data.capabilities.perp.short} /> : (
                  <section className="dashboard-panel dashboard-positions" id="positions" tabIndex={-1} aria-labelledby="devnet-market-title">
                    <header className="dashboard-panel-heading"><h2 id="devnet-market-title">Trading unavailable</h2></header>
                    <p className="dashboard-empty">Market data, orders, and positions require the Devnet backend.</p>
                  </section>
                )}
              </div>
            </>}
          </div>
        </main>
      </div>
    </div>
  );
}
