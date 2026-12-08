"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type Ref } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Calculator as CalculatorIcon, ChevronDown, CircleHelp, RefreshCw, Split } from "lucide-react";
import type { HedgeResult, Mode } from "@/lib/api/contract";
import { createClient } from "@/lib/api/client";
import { exampleInputs, formatUsd, offsetPercent, toHedgeRequest, type ScenarioInputs } from "@/lib/money/scenario";
import type { DemoVariant } from "@/mocks/market";
import { Pico } from "@/components/layout/pico";

type Props = {
  mode: Mode;
  variant: DemoVariant;
  initialResult: HedgeResult | null;
  headingRef: Ref<HTMLHeadingElement>;
  step: number;
  setStep: (step: number) => void;
};

type NumericField = Exclude<keyof ScenarioInputs, "direction">;

function resultSteps(result: HedgeResult) {
  const additional = BigInt(result.additionalBill.atoms);
  const offset = result.grossEstimatedPnl ? BigInt(result.grossEstimatedPnl.atoms) : null;
  const remaining = result.remainingBeforeCosts ? BigInt(result.remainingBeforeCosts.atoms) : null;
  return [
    {
      icon: ArrowUpRight,
      amount: formatUsd(result.additionalBill, { signed: true }),
      label: additional > 0n ? "GPU bill increase" : additional < 0n ? "GPU bill decrease" : "GPU bill change",
      description: additional > 0n ? "Your GPU bill rises by " + formatUsd(result.additionalBill) + ". Your rental provider sets that price." : "Your bill changes with the price your rental provider charges.",
      color: "increase",
    },
    {
      icon: ArrowDownRight,
      amount: formatUsd(result.grossEstimatedPnl),
      label: offset === null ? "Estimated offset unknown" : offset < 0n ? "Estimated position loss" : "Estimated offset",
      description: offset === null ? "Enter a hypothetical position size to estimate an offset." : offset > 0n ? "In this simulation, the position offsets " + formatUsd(result.grossEstimatedPnl) + " before costs. It follows the market reference price." : "The simulated position follows the market reference, before fees and funding.",
      color: offset !== null && offset >= 0n ? "offset" : "increase",
    },
    {
      icon: Split,
      amount: formatUsd(result.remainingBeforeCosts, { signed: true }),
      label: remaining !== null && remaining < 0n ? "You pay less" : remaining !== null && remaining > 0n ? "You still pay more" : "Remaining bill change",
      description: remaining !== null && remaining > 0n ? "You still pay " + formatUsd(result.remainingBeforeCosts) + " more before costs." : "The result is the signed bill change after the simulated offset and before costs.",
      color: "remainder",
    },
  ];
}

export function Calculator({ mode, variant, initialResult, headingRef, step, setStep }: Props) {
  const [inputs, setInputs] = useState<ScenarioInputs>(mode === "mock" ? { ...exampleInputs } : {
    hours: "", providerInitial: "", providerScenario: "", indexInitial: "", indexScenario: "",
    direction: "long", exposure: "", fees: "", funding: "",
  });
  const [result, setResult] = useState(initialResult);
  const [applied, setApplied] = useState(() => initialResult ? toHedgeRequest(exampleInputs) : null);
  const [pending, setPending] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const api = useMemo(() => createClient(mode, variant), [mode, variant]);

  useEffect(() => () => request.current?.abort(), []);

  function update<K extends keyof ScenarioInputs>(field: K, value: ScenarioInputs[K]) {
    request.current?.abort();
    setInputs((current) => ({ ...current, [field]: value }));
    setPending(false);
    setDirty(true);
    setError("");
  }

  function reset() {
    request.current?.abort();
    setInputs({ ...exampleInputs });
    setResult(initialResult);
    setApplied(initialResult ? toHedgeRequest(exampleInputs) : null);
    setStep(0);
    setDirty(false);
    setPending(false);
    setError("");
  }

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    request.current?.abort();
    setError("");
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      const data = toHedgeRequest(inputs);
      const calculated = await api.calculate(data, controller.signal);
      if (controller.signal.aborted) return;
      setResult(calculated);
      setApplied(data);
      setStep(0);
      setDirty(false);
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : "The calculation failed. Check the inputs and try again.");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  function field(name: NumericField, label: string, unit: string, help?: string) {
    return (
      <div className="field">
        <label htmlFor={name}>{label}</label>
        <span className="field-value">
          <input id={name} type="text" inputMode="decimal" autoComplete="off" maxLength={24}
            value={inputs[name]} aria-describedby={help ? name + "-help" : undefined}
            onChange={(event) => update(name, event.target.value)} />
          <span className="field-unit" aria-hidden="true">{unit}</span>
        </span>
        {help && <small id={name + "-help"}>{help}</small>}
      </div>
    );
  }

  const steps = result ? resultSteps(result) : null;
  const offset = result ? offsetPercent(result) : null;

  return (
    <section id="calculator" className="panel calculator-panel" aria-labelledby="calculator-title">
      <div className="panel-intro calculator-intro">
        <div className="panel-mark"><CalculatorIcon size={20} aria-hidden="true" /></div>
        <div><h2 id="calculator-title" tabIndex={-1} ref={headingRef}>GPU bill calculator</h2><p>Model rental costs and an optional position.</p></div>
        <span className="soft-label calculator-badge">USD simulation</span>
      </div>

      {result && steps && (
        <div className="result-block" aria-busy={pending}>
          <div className="result-caption">Scenario breakdown <span>Before fees and funding</span></div>
          <ol className="result-grid">
            {steps.map(({ color, amount, label, icon: Icon }, index) => (
              <li key={label}>
                <button type="button" className={"result-tile " + color} aria-pressed={step === index}
                  onClick={() => setStep(index)}>
                  <span className="metric-label"><Icon size={15} aria-hidden="true" />{label}</span>
                  <strong className="metric-amount" key={amount}>{amount}</strong>
                </button>
              </li>
            ))}
          </ol>
          <div className="result-guide" aria-live="polite">
            <span className="guide-mascot"><Pico step={step} /></span>
            <p>{steps[step].description}</p>
          </div>
          {applied && <dl className="rate-comparison">
            <div><dt>Rental provider</dt><dd>{formatUsd(applied.providerInitial, { fixed: true })} <ArrowRight size={12} aria-label="to" /> {formatUsd(applied.providerScenario, { fixed: true })} / hr</dd></div>
            <div><dt>Market reference</dt><dd>{formatUsd(applied.indexInitial, { fixed: true })} <ArrowRight size={12} aria-label="to" /> {formatUsd(applied.indexScenario, { fixed: true })} / hr</dd></div>
          </dl>}
          {offset !== null && (
            <div className="cost-comparison">
              <div className="cost-bar" role="img" aria-label={offset + "% offset, " + (100 - offset) + "% remaining"}>
                <div className="covered" style={{ width: offset + "%" }} />
              </div>
              <p><span><i /> {formatUsd(result.grossEstimatedPnl)} offset</span><span><i /> {formatUsd(result.remainingBeforeCosts)} remaining</span></p>
            </div>
          )}
          <div className="bill-totals">
            <span>Current bill <strong>{formatUsd(result.initialBill)}</strong></span>
            <ArrowRight size={16} aria-hidden="true" />
            <span>Scenario bill <strong>{formatUsd(result.scenarioBill)}</strong></span>
          </div>
          <p className="net-note">
            <CircleHelp size={17} aria-hidden="true" />
            {result.netEstimatedPnl === null
              ? result.grossEstimatedPnl === null
                ? "Net result unavailable because hypothetical exposure is unknown."
                : "Net result unavailable because fees or funding are unknown."
              : "After costs: " + formatUsd(result.netEstimatedPnl, { signed: true }) + " position result, " + formatUsd(result.remainingAfterCosts, { signed: true }) + " bill change."}
          </p>
        </div>
      )}

      {mode === "devnet" && <p className="form-status">The calculator is unavailable in devnet mode during F1. Switch to mock mode to try the fixture.</p>}
      <form onSubmit={calculate} className="scenario-form">
        <fieldset disabled={mode === "devnet"}>
          <legend className="sr-only">Bill scenario inputs</legend>
          <div className="input-intro">
            <h3>Scenario inputs</h3>
            <button type="button" className="text-button reset-button" onClick={reset}><RefreshCw size={15} aria-hidden="true" /> Reset example</button>
          </div>
          <div className="hours-input">{field("hours", "GPU hours", "hours")}</div>
          <div className="price-groups">
            <fieldset className="price-group provider">
              <legend><span />Rental provider price</legend>
              <p>What you pay for each GPU hour.</p>
              <div className="paired-inputs">
                {field("providerInitial", "Current provider price", "$/hr")}
                {field("providerScenario", "Scenario provider price", "$/hr")}
              </div>
            </fieldset>
            <fieldset className="price-group index">
              <legend><span />Market reference price</legend>
              <p>The index your simulated position follows.</p>
              <div className="paired-inputs">
                {field("indexInitial", "Current market reference", "$/hr")}
                {field("indexScenario", "Scenario market reference", "$/hr")}
              </div>
            </fieldset>
          </div>
          <details className="position-settings">
            <summary>Hypothetical position and costs <ChevronDown size={16} aria-hidden="true" /></summary>
            <div className="paired-inputs">
              <label className="field"><span>Position direction</span>
                <select value={inputs.direction} onChange={(event) => update("direction", event.target.value === "short" ? "short" : "long")}>
                  <option value="long">Long · gains if index rises</option>
                  <option value="short">Short · gains if index falls</option>
                </select>
              </label>
              {field("exposure", "Exposure hours", "hours", "Hypothetical GPU hours. This does not set any order size.")}
              {field("fees", "Fees", "USD", "Leave blank if unknown.")}
              {field("funding", "Funding", "USD", "Negative means funding is received.")}
            </div>
          </details>
          <div className="calculate-actions">
            <button type="submit" className="primary-button" disabled={pending}><CalculatorIcon size={17} aria-hidden="true" /> {pending ? "Calculating…" : "Calculate bill"}</button>
            <span role="status">{dirty ? "Inputs changed. Calculate to update the amounts above." : "Wallet optional"}</span>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
        </fieldset>
      </form>
    </section>
  );
}
