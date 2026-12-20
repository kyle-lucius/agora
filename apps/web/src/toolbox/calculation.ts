export type Calculation = { value: string; left?: number; operator?: string; replace?: boolean };
export const initial: Calculation = { value: '0', replace: true };

export function calculate(state: Calculation, key: string): Calculation {
  if (key === 'AC') return initial;
  if (state.value === 'Error') state = initial;
  const { value, operator, left, replace } = state;
  if (/^[0-9.]$/.test(key)) {
    const old = replace ? '0' : value;
    if ((key === '.' && old.includes('.')) || old.includes('e') || old.length >= 15) return state;
    return { ...state, value: old === '0' && key !== '.' ? key : old + key, replace: false };
  }
  if (key === '⌫') return replace || value.includes('e') ? state : { ...state, value: value.slice(0, -1).replace(/^-$/, '') || '0' };
  const n = Number(value);
  if (key === '±' || key === '%') {
    const adjusted = key === '±' ? -n : n / 100;
    return { ...state, value: String(Number(adjusted.toPrecision(14))), replace: key === '%' && !operator };
  }
  if (!['+', '−', '×', '÷', '='].includes(key)) return state;
  let result = n;
  if (operator && left !== undefined && !replace) {
    if (operator === '+') result = left + n;
    if (operator === '−') result = left - n;
    if (operator === '×') result = left * n;
    if (operator === '÷') result = left / n;
  }
  if (!Number.isFinite(result)) return { value: 'Error', replace: true };
  const output = { value: String(Number(result.toPrecision(14))), replace: true };
  return key === '=' ? output : { ...output, operator: key, left: result };
}

export function clockText(ms: number) {
  const s = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map(v => String(v).padStart(2, '0')).join(':');
}
