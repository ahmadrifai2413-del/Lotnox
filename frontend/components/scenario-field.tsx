import { useId } from 'react';
import type { NumericField } from '../lib/simulation';

type FieldProps = {
  field: NumericField;
  label: string;
  value: string;
  error?: string;
  onChange: (field: NumericField, value: string) => void;
  unit?: string;
};

export function ScenarioField({ field, label, value, error, onChange, unit }: FieldProps) {
  const id = useId();
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="input-shell">
      <input id={id} type="text" inputMode={field === 'funding' ? 'text' : 'decimal'} autoComplete="off" spellCheck={false} maxLength={18}
        value={value} onChange={(event) => onChange(field, event.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} />
      {unit && <span aria-hidden="true">{unit}</span>}
    </div>
    {error && <small id={`${id}-error`} className="field-error">{error}</small>}
  </div>;
}

