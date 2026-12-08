import { formatWireUsd } from '../../lib/api/client';
import type { HedgeResult } from '../../lib/api/schemas';
import type { NumericField, Scenario } from '../../lib/simulation';
import { Icon } from '../icons';
import { ScenarioField } from '../scenario-field';

type Changes = (field: NumericField | 'side', value: string) => void;

export function DashboardResults({ result }: { result: HedgeResult | null }) {
  return (
    <dl className="dashboard-results" aria-label="Scenario results" aria-live="polite">
      <div><dt>Rental bill change</dt><dd>{formatWireUsd(result?.additionalBill ?? null, true)}</dd></div>
      <div><dt>Gross hedge P&amp;L</dt><dd>{formatWireUsd(result?.grossEstimatedPnl ?? null, true)}</dd></div>
      <div><dt>Remaining before costs</dt><dd>{formatWireUsd(result?.remainingBeforeCosts ?? null, true)}</dd></div>
    </dl>
  );
}

export function DashboardCalculator({ scenario, errors, result, onChange, onReset, showResults }: {
  scenario: Scenario;
  errors: Partial<Record<NumericField, string>>;
  result: HedgeResult | null;
  onChange: Changes;
  onReset: () => void;
  showResults: boolean;
}) {
  const field = (name: NumericField, label: string, unit?: string) =>
    <ScenarioField field={name} label={label} unit={unit} value={scenario[name]} error={errors[name]} onChange={onChange} />;

  return (
    <section className="dashboard-panel dashboard-calculator" id="calculator" tabIndex={-1} aria-labelledby="dashboard-calculator-title">
      <header className="dashboard-panel-heading">
        <div><h2 id="dashboard-calculator-title">Bill calculator</h2><p>Model the effect of changing rental and reference prices.</p></div>
        <button className="button dashboard-secondary" type="button" onClick={onReset}><Icon name="reset" /> Reset 300h example</button>
      </header>
      {showResults && <DashboardResults result={result} />}
      <div className="dashboard-calculator-fields">
        {field('hours', 'Rental usage', 'GPU-hours')}
        <div className="dashboard-rates">
          <fieldset>
            <legend>Provider rental rate</legend>
            <div className="input-grid">{field('providerStart', 'Initial rate', '$')}{field('providerEnd', 'Scenario rate', '$')}</div>
          </fieldset>
          <fieldset>
            <legend>H100 reference price</legend>
            <div className="input-grid">{field('indexStart', 'Initial price', '$')}{field('indexEnd', 'Scenario price', '$')}</div>
          </fieldset>
        </div>
        <details className="advanced dashboard-advanced">
          <summary>Hedge settings <Icon name="chevron" /></summary>
          <div className="input-grid">
            <label className="field">Simulated direction
              <select value={scenario.side} onChange={(event) => onChange('side', event.target.value)}>
                <option value="long">Long</option><option value="short">Short</option>
              </select>
            </label>
            {field('exposure', 'Hypothetical exposure', 'GPU-h')}
            {field('fee', 'Fees (optional)', '$')}{field('funding', 'Funding (optional)', '$')}
          </div>
          <p>Positive funding is a cost. Negative funding is a credit.</p>
        </details>
      </div>
      <div className="dashboard-calculator-note">
        {result && <p>Rental bill <strong>{formatWireUsd(result.initialBill)} <Icon name="arrow" /> {formatWireUsd(result.scenarioBill)}</strong></p>}
        <p>{result?.netEstimatedPnl ? `Net hedge result ${formatWireUsd(result.netEstimatedPnl, true)}` : 'Enter both costs to see the net hedge result.'}</p>
      </div>
    </section>
  );
}
