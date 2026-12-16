export function shouldCountWrong(verdict: any): boolean {
  if (!verdict) return false;
  return verdict.outcome === 'wrong' && verdict.countWrong === true;
}
