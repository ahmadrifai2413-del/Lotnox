'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { example, formatUsd, simulate, type NumericField, type Scenario } from '../lib/simulation';
import { Icon } from './icons';
import { RateChart, formatRate } from './rate-chart';
import { RollingAmount } from './rolling-amount';
import { ScenarioField } from './scenario-field';
import { useReducedMotion } from './use-reduced-motion';
import { useViewportReveal } from './use-viewport-reveal';

type FlowPlayback = { index: number; sequence: number; playing: boolean };

function startFlow(current: FlowPlayback): FlowPlayback {
  return { index: 0, sequence: current.sequence + 1, playing: true };
}

function ScenarioDiagram({ scenario, result, editorOpen }: { scenario: Scenario; result: ReturnType<typeof simulate>['result']; editorOpen: boolean }) {
  const [playback, setPlayback] = useState<FlowPlayback>({ index: 1, sequence: 0, playing: false });
  const reducedMotion = useReducedMotion();
  const hasPlayed = useRef(false);
  const diagramId = useId();
  const { ref, inView } = useViewportReveal<HTMLDivElement>(0.4);
  const ready = result !== null;
  const branches = [
    {
      id: 'rental', icon: 'trend', title: 'Provider rental', context: 'INITIAL → SCENARIO BILL',
      inputs: result ? <>{formatUsd(result.initialBill)} <Icon name="arrow" /> {formatUsd(result.scenarioBill)}</> : '—',
      label: 'Bill change', amount: result ? formatUsd(result.billChange, true) : '—',
    },
    {
      id: 'hedge', icon: 'layers', title: 'H100 reference', context: 'USD / GPU-HOUR',
      inputs: result ? <>{formatRate(Number(scenario.indexStart))} <Icon name="arrow" /> {formatRate(Number(scenario.indexEnd))}</> : '—',
      label: 'Gross hedge P&L', amount: result ? formatUsd(result.gross, true) : '—',
    },
    {
      id: 'remaining', icon: 'scale', title: 'Remaining exposure', context: 'BEFORE COSTS',
      inputs: 'Bill change − gross hedge P&L',
      label: 'Remaining change', amount: result ? formatUsd(result.gap, true) : '—',
    },
  ] as const;
  const lastIndex = branches.length - 1;
  const active = branches[playback.index].id;

  useEffect(() => {
    if (!inView || !ready || editorOpen || reducedMotion || hasPlayed.current) return;

    const timer = window.setTimeout(() => {
      if (hasPlayed.current) return;
      hasPlayed.current = true;
      setPlayback(startFlow);
    }, 185);
    return () => window.clearTimeout(timer);
  }, [inView, ready, editorOpen, reducedMotion]);

  useEffect(() => {
    if (editorOpen) hasPlayed.current = true;
    if (editorOpen || !ready || reducedMotion) {
      setPlayback((current) => current.playing ? { ...current, playing: false } : current);
    }
  }, [editorOpen, ready, reducedMotion]);

  useEffect(() => {
    if (!playback.playing || !inView || !ready || reducedMotion) return;

    const timer = window.setTimeout(() => {
      setPlayback((current) => {
        if (!current.playing || current.sequence !== playback.sequence) return current;
        if (current.index === lastIndex) return { ...current, playing: false };
        return { index: current.index + 1, sequence: current.sequence + 1, playing: true };
      });
    }, 1150);
    return () => window.clearTimeout(timer);
  }, [playback, inView, ready, reducedMotion, lastIndex]);

  function selectBranch(index: number) {
    hasPlayed.current = true;
    setPlayback((current) => ({ index, sequence: current.sequence + 1, playing: false }));
  }

  function toggleReplay() {
    hasPlayed.current = true;
    const diagram = ref.current;
    if (!playback.playing && diagram && (!inView || diagram.getBoundingClientRect().top < 0)) {
      diagram.scrollIntoView({ block: 'start' });
    }
    setPlayback((current) => current.playing ? { ...current, playing: false } : startFlow(current));
  }

  return <div className="sim-flow-wrap">
    <div className="sim-flow" id={diagramId} ref={ref} data-active={active} data-in-view={inView} data-trace={playback.sequence > 0}>
      <div className="sim-flow-guides" aria-hidden="true"><span /><span /><span /></div>
      <div className="sim-flow-rail">
        <div className="sim-flow-track">
          <div className="sim-flow-node">
            <div>
              <strong>H100 scenario</strong>
              <span className="mono">{result ? `${scenario.hours.trim()} GPU-hours · ${scenario.side === 'long' ? 'Long' : 'Short'} hedge` : 'Check scenario inputs'}</span>
            </div>
            <Icon name="sliders" />
          </div>
          <span key={playback.sequence} className="sim-flow-connector" aria-hidden="true" />
        </div>
      </div>
      <div className="result-grid" role="group" aria-label="Scenario results">
        {branches.map((branch, index) => <button key={branch.id} type="button" className="sim-flow-branch" aria-pressed={active === branch.id}
          onClick={() => selectBranch(index)}>
          <span className="sim-flow-card">
            <span className="sim-flow-card-body">
              <span className="sim-flow-icon"><Icon name={branch.icon} /></span>
              <span className="sim-flow-card-title">{branch.title}</span>
              <span className="sim-flow-context mono">{branch.context}</span>
              <span className="sim-flow-inputs">{branch.inputs}</span>
            </span>
          </span>
          <span className="sim-flow-output">
            <span key={index === playback.index ? playback.sequence : 0} className="sim-flow-output-body">
              <span>{branch.label}</span><RollingAmount value={branch.amount} />
            </span>
          </span>
        </button>)}
      </div>
      <p className="sr-only" role="status" aria-atomic="true">
        {result ? branches.map((branch) => `${branch.label} ${branch.amount}`).join('. ') : 'Check scenario inputs to calculate the results.'}
      </p>
    </div>
    <div className="sim-flow-controls">
      <button type="button" className="button button-outline sim-flow-replay" aria-controls={diagramId} disabled={!ready} onClick={toggleReplay}>
        <Icon name={playback.playing ? 'pause' : 'reset'} /> {playback.playing ? 'Pause flow' : 'Replay flow'}
      </button>
    </div>
  </div>;
}

export function Simulator() {
  const [scenario, setScenario] = useState<Scenario>(example);
  const [revision, setRevision] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const editor = useRef<HTMLDetailsElement>(null);
  const { result, errors } = simulate(scenario);
  const update = (field: NumericField, value: string) => setScenario((current) => ({ ...current, [field]: value }));
  const loadExample = () => { setScenario(example); setRevision((current) => current + 1); };
  const field = (name: NumericField, label: string, unit?: string) =>
    <ScenarioField field={name} label={label} unit={unit} value={scenario[name]} error={errors[name]} onChange={update} />;
  const editScenario = () => {
    const panel = editor.current;
    if (!panel) return;
    panel.open = true;
    panel.querySelector('input')?.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start' });
  };

  return (
    <div className="simulator">
      <div className="section-intro">
        <div>
          <h2 id="simulator-title">What if GPU prices rise?</h2>
          <p>See how much a hedge could offset and how much of the increase remains.</p>
        </div>
        <button type="button" className="button button-outline edit-scenario" onClick={editScenario} aria-controls="scenario-settings" aria-expanded={editorOpen}>
          Edit scenario <Icon name="sliders" />
        </button>
      </div>
      <ScenarioDiagram scenario={scenario} result={result} editorOpen={editorOpen} />
      <details className="sim-editor" ref={editor} id="scenario-settings" onToggle={(event) => setEditorOpen(event.currentTarget.open)}>
        <summary>Scenario inputs <Icon name="chevron" /></summary>
        <header className="sim-toolbar">
          <div><span className="sim-title">H100 bill simulation</span><span className="scenario-label mono">ILLUSTRATIVE SCENARIO</span></div>
          <button type="button" className="button button-outline example-button" onClick={loadExample}><Icon name="reset" /> Load 300h example</button>
        </header>
        <div className="sim-grid">
          <div className="sim-inputs" role="group" aria-label="Simulation inputs">
            <div className="usage-input">{field('hours', 'Rental usage', 'GPU-hours')}</div>
            <fieldset><legend><i className="line-dot provider" /> Provider rental rate <small>USD / HOUR</small></legend>
              <div className="input-grid">{field('providerStart', 'Initial rate', '$')}{field('providerEnd', 'Scenario rate', '$')}</div>
            </fieldset>
            <fieldset><legend><i className="line-dot index" /> H100 reference price <small>USD / HOUR</small></legend>
              <div className="input-grid">{field('indexStart', 'Initial price', '$')}{field('indexEnd', 'Scenario price', '$')}</div>
            </fieldset>
            <details className="advanced">
              <summary>Hedge settings <Icon name="chevron" /></summary>
              <div className="input-grid advanced-fields">
                <label className="field">Position<select value={scenario.side} onChange={(event) => setScenario((current) => ({ ...current, side: event.target.value === 'short' ? 'short' : 'long' }))}><option value="long">Long</option><option value="short">Short</option></select></label>
                {field('exposure', 'Hedge exposure', 'GPU-h')}{field('fee', 'Fees (optional)', '$')}{field('funding', 'Funding (optional)', '$')}
              </div>
              <p>Positive funding is a cost. Negative funding is a credit.</p>
            </details>
          </div>
          <div className="sim-outputs">
            <RateChart scenario={scenario} ready={result !== null} revision={revision} />
            {result && <div className="bill-summary"><span>Rental bill</span><strong>{formatUsd(result.initialBill)} <Icon name="arrow" /> {formatUsd(result.scenarioBill)}</strong></div>}
            {result && <p className="net-note"><Icon name="info" /> {result.net === null ? 'Net hedge result unavailable until fees and funding are entered.' : `Net hedge P&L after costs: ${formatUsd(result.net, true)}.`}</p>}
            <a className="link-plain sim-back-to-results" href="#simulator">Back to results <Icon name="diagonal" /></a>
          </div>
        </div>
      </details>
    </div>
  );
}
