export const precision = 1_000_000n;
const dollarPrecision = precision * precision;
const usdFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export const example = {
  hours: '300',
  providerStart: '3.50',
  providerEnd: '4.30',
  indexStart: '3.50',
  indexEnd: '3.80',
  side: 'long' as 'long' | 'short',
  exposure: '300',
  fee: '',
  funding: '',
};

export type Scenario = typeof example;
export type NumericField = Exclude<keyof Scenario, 'side'>;

const fieldRules: Record<NumericField, 'hours' | 'price' | 'fee' | 'funding'> = {
  hours: 'hours', exposure: 'hours', providerStart: 'price', providerEnd: 'price',
  indexStart: 'price', indexEnd: 'price', fee: 'fee', funding: 'funding',
};

function parseDecimal(rawValue: string): bigint | null {
  const value = rawValue.trim();
  if (!/^-?(?:\d{1,10}(?:\.\d{0,6})?|\.\d{1,6})$/.test(value)) return null;
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
  const amount = BigInt(whole || '0') * precision + BigInt(fraction.padEnd(6, '0'));
  return value.startsWith('-') ? -amount : amount;
}

export function parseScenario(scenario: Scenario) {
  const errors: Partial<Record<NumericField, string>> = {};
  const values: Partial<Record<NumericField, bigint>> = {};
  for (const field of Object.keys(fieldRules) as NumericField[]) {
    const kind = fieldRules[field];
    const optional = kind === 'fee' || kind === 'funding';
    if (optional && !scenario[field].trim()) continue;
    const amount = parseDecimal(scenario[field]);
    const maximum = (kind === 'hours' ? 1_000_000_000n : 1_000_000n) * precision;
    if (amount === null) errors[field] = 'Use a number with up to 6 decimals.';
    else if (kind === 'price' && amount <= 0n) errors[field] = 'Enter a price above zero.';
    else if (kind !== 'funding' && amount < 0n) errors[field] = 'Enter zero or a positive number.';
    else if (amount > maximum || amount < -maximum) errors[field] = `Maximum ${usdFormatter.format(maximum / precision)}.`;
    else values[field] = amount;
  }
  return { errors, values: Object.keys(errors).length ? null : values };
}

export function simulate(scenario: Scenario) {
  const { errors, values } = parseScenario(scenario);
  if (!values) return { errors, result: null };

  const { hours = 0n, providerStart = 0n, providerEnd = 0n, indexStart = 0n, indexEnd = 0n, exposure = 0n, fee, funding } = values;
  const initialBill = hours * providerStart;
  const scenarioBill = hours * providerEnd;
  const billChange = scenarioBill - initialBill;
  const gross = (scenario.side === 'long' ? 1n : -1n) * (indexEnd - indexStart) * exposure;
  // Funding is a cost when positive and a credit when negative.
  const net = fee === undefined || funding === undefined ? null : gross - (fee + funding) * precision;
  return { errors, result: { initialBill, scenarioBill, billChange, gross, gap: billChange - gross, net } };
}

export function formatUsd(amount: bigint, signed = false) {
  const absolute = amount < 0n ? -amount : amount;
  const cents = (absolute * 100n + dollarPrecision / 2n) / dollarPrecision;
  const sign = cents === 0n ? '' : amount < 0n ? '−' : signed ? '+' : '';
  const remainder = cents % 100n;
  return `${sign}$${usdFormatter.format(cents / 100n)}${remainder ? `.${String(remainder).padStart(2, '0')}` : ''}`;
}
