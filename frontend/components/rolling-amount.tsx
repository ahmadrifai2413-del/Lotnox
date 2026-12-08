import type { CSSProperties } from 'react';

export function RollingAmount({ value, className }: { value: string; className?: string }) {
  if (value.length > 7) return <strong className={className}>{value}</strong>;

  return <strong className={className}>
    <span className="sr-only">{value}</span>
    <span className="rolling-visual" aria-hidden="true">
      {Array.from(value, (character, index) => {
        if (!/^[0-9]$/.test(character)) return <span key={index}>{character}</span>;
        const digit = Number(character);
        return <span key={index} className="rolling-digit" style={{ '--digit': digit, '--digit-order': index } as CSSProperties}>
          <span className="rolling-wheel">
            {Array.from({ length: digit + 1 }, (_, number) => <span key={number}>{number}</span>)}
          </span>
        </span>;
      })}
    </span>
  </strong>;
}
