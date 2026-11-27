export function formatMoney(amount: number): string {
  const rounded = Math.round((Number(amount) || 0) * 100) / 100;
  const hasDecimals = Math.abs(rounded % 1) > 0.001;
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

export function getCashDenominations(currency: string): number[] {
  const c = currency.trim();
  if (c === 'د.ع' || c.toUpperCase() === 'IQD' || c.includes('عراقي')) {
    return [1000, 5000, 10000, 25000, 50000];
  }
  return [10, 50, 100, 200, 500];
}
