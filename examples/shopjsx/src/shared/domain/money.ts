// Money is stored in minor units (kopecks) to avoid floating-point.
export type Money = number;

export function formatMoney(amount: Money, currency: string = '₽'): string {
  const major = Math.floor(amount / 100);
  const formatted = major.toLocaleString('ru-RU');
  return `${formatted} ${currency}`;
}

export function addMoney(a: Money, b: Money): Money { return a + b; }
export function multiplyMoney(a: Money, n: number): Money { return Math.round(a * n); }
