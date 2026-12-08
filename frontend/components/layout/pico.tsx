export function Pico({ step }: { step: number }) {
  return (
    <span className="pico" data-step={step} aria-hidden="true">
      <span className="pico-antenna" />
      <span className="pico-port pico-port-left" />
      <span className="pico-port pico-port-right" />
      <span className="pico-case">
        <span className="pico-top-line" />
        <span className="pico-display">
          <span className="pico-eyes"><i /><i /></span>
          <span className="pico-mouth" />
        </span>
        <span className="pico-status"><i /><i /><i /></span>
      </span>
    </span>
  );
}
