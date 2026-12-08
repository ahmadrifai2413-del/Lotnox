import { invalid } from "../api/errors";
export function roundDownToStep(atoms: bigint, step: bigint) {
  if (atoms < 0n || step <= 0n) throw invalid("Invalid atoms or step");
  return atoms - (atoms % step);
}
export function roundUpToStep(atoms: bigint, step: bigint) {
  const floor = roundDownToStep(atoms, step);
  return floor === atoms ? atoms : floor + step;
}
export function minAfterSlippage(afterFeeAtoms: bigint, bps: number) {
  if (
    afterFeeAtoms < 0n ||
    !Number.isSafeInteger(bps) ||
    bps < 0 ||
    bps > 10000
  )
    throw invalid("Invalid minimum output inputs");
  return (afterFeeAtoms * BigInt(10000 - bps)) / 10000n;
}
export function conservativeFee(atoms: bigint, bps: number) {
  if (atoms < 0n || !Number.isSafeInteger(bps) || bps < 0 || bps > 10000)
    throw invalid("Invalid fee inputs");
  return (atoms * BigInt(bps) + 9999n) / 10000n;
}
