import type { Scenario } from '../lib/simulation';

const chartFormatter = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
export const formatRate = (value: number) => `$${chartFormatter.format(value)}`;

export function RateChart({ scenario, ready, revision, showRates = false }: {
  scenario: Scenario; ready: boolean; revision: number; showRates?: boolean;
}) {
  const [providerStart, providerEnd, indexStart, indexEnd] = [scenario.providerStart, scenario.providerEnd, scenario.indexStart, scenario.indexEnd].map(Number);
  const rates = [providerStart, providerEnd, indexStart, indexEnd];
  const low = Math.min(...rates);
  const high = Math.max(...rates);
  const range = Math.max(high - low, high * .1, .1);
  const min = Math.max(0, low - range * .27);
  const max = high + range * .25;
  const scale = (rate: number) => 118 - (rate - min) * 100 / (max - min);
  const rows = [
    { key: 'provider', start: providerStart, end: providerEnd, name: 'Provider rate' },
    { key: 'index', start: indexStart, end: indexEnd, name: 'H100 reference' },
  ];
  return <div className="chart">
    <div className="chart-header">
      <span className="mono">USD / GPU-HOUR</span>
      <div className="chart-legend">
        {rows.map((row) => <span key={row.key}><i className={row.key} />{row.name}
          {showRates && ready && <small>{formatRate(row.start)} → {formatRate(row.end)}</small>}
        </span>)}
      </div>
    </div>
    {ready ? <>
      <div key={revision} className="chart-stage" role="img" aria-label={rows.map((row) => `${row.name} from ${formatRate(row.start)} to ${formatRate(row.end)}`).join('. ')}>
        <svg className="chart-svg" viewBox="0 0 400 136" preserveAspectRatio="none" aria-hidden="true">
          <path d="M15 16h370M15 42h370M15 68h370M15 94h370M15 120h370M18 16v104M200 16v104M382 16v104" className="chart-guide" />
          {showRates && <path className="chart-provider-area" fill="#edf2ff" d={`M18 120 V${scale(providerStart)} L382 ${scale(providerEnd)} V120Z`} />}
          <g className="chart-series">{rows.map((row) => <path key={row.key} className={`chart-line chart-line--${row.key}`} d={`M18 ${scale(row.start)} L382 ${scale(row.end)}`} />)}</g>
        </svg>
        {rows.map((row) => <span key={row.key} className={`chart-end chart-end--${row.key}`} style={{ top: `${scale(row.end) / 1.36}%` }} aria-hidden="true" />)}
      </div>
      <div className="chart-axis mono"><span>INITIAL</span><span>SCENARIO</span></div>
    </> : <div className="chart-empty">Correct the highlighted inputs to see the comparison.</div>}
  </div>;
}
