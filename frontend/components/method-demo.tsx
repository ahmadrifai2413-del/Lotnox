'use client';

import { useState, type CSSProperties } from 'react';
import { example, formatUsd, simulate } from '../lib/simulation';
import { Icon } from './icons';
import { formatRate } from './rate-chart';
import { RollingAmount } from './rolling-amount';
import { useViewportReveal } from './use-viewport-reveal';

const sourceRows = [
  { label: 'RENTAL USAGE', value: `${example.hours} GPU-hours` },
  { label: 'PROVIDER RATE', value: `${formatRate(Number(example.providerStart))} → ${formatRate(Number(example.providerEnd))} / hour` },
  { label: 'H100 REFERENCE', value: `${formatRate(Number(example.indexStart))} → ${formatRate(Number(example.indexEnd))} / hour` },
  { label: 'HEDGE EXPOSURE', value: `${example.side === 'long' ? 'Long' : 'Short'} · ${example.exposure} GPU-hours` },
];
const segments = [4, 21, 9, 15, 4, 8, 19];

export function MethodDemo() {
  const [replay, setReplay] = useState(0);
  const { ref, inView } = useViewportReveal<HTMLDivElement>();
  const { result } = simulate(example);
  if (!result) return null;

  const metrics = [
    { label: 'Rental bill', context: 'Scenario total', value: formatUsd(result.scenarioBill) },
    { label: 'Bill change', context: 'Compared with initial bill', value: formatUsd(result.billChange, true) },
    { label: 'Hedge P&L', context: 'Gross estimate', value: formatUsd(result.gross, true) },
    { label: 'Remaining', context: 'Before costs', value: formatUsd(result.gap, true) },
  ];

  function replayExample() {
    if (!inView) ref.current?.scrollIntoView({ block: 'start' });
    setReplay((current) => current + 1);
  }

  return <div className="method-demo" ref={ref} data-in-view={inView} role="group" aria-label="Illustrative H100 scenario">
    <div key={replay} className="method-demo-flow">
      <div className="method-inputs">
        <div className="method-scanner">
          <Icon name="sliders" />
          <p>Scenario calculation</p>
          <div className="method-segments" aria-hidden="true">
            {segments.map((width, index) => <span key={index} style={{ '--segment-width': width, '--segment-order': index } as CSSProperties} />)}
          </div>
        </div>
        <ul className="method-source-list" aria-label="Example inputs">
          {sourceRows.map(({ label, value }, index) => <li key={label} className="method-source" style={{ '--source-order': index } as CSSProperties}>
            <span className="mono">{label}</span><span>{value}</span>
          </li>)}
        </ul>
      </div>
      <dl className="method-metrics" aria-label="Calculated results">
        {metrics.map(({ label, context, value }, index) => <div key={label} className="method-metric" style={{ '--metric-order': index } as CSSProperties}>
          <dt>{label}<small>{context}</small></dt>
          <dd><RollingAmount value={value} className="method-value" /></dd>
        </div>)}
      </dl>
    </div>
    <button type="button" className="button method-replay" onClick={replayExample}><Icon name="reset" /> Replay example</button>
  </div>;
}
