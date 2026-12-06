/**
 * Seeded small withdrawals for the medicaid-lookback statements.
 * Seed 7720. The same month always rebuilds to the same lines.
 */

const LABELS = ["GROCERY MARKET", "PHARMACY", "PHONE BILL", "UTILITY PAYMENT", "SMALL CHECK"];

function mix(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export type FillerLine = { day: number; description: string; amount: string };

export function monthWithdrawals(year: number, month: number, blockedDays: readonly number[] = []): FillerLine[] {
  const random = mix(7720 + year * 100 + month);
  const count = 16 + Math.floor(random() * 5);
  const blocked = new Set([1, 3, ...blockedDays]);
  const days: number[] = [];
  for (let day = 4; day <= 28 && days.length < count; day += 1) {
    if (!blocked.has(day)) days.push(day);
  }
  return days.slice(0, count).map((day, index) => {
    const cents = 100 + Math.floor(random() * 49800);
    const amount = (cents / 100).toFixed(2);
    const description = LABELS[index % LABELS.length]!;
    return { day, description, amount: Number(amount) >= 500 ? "499.00" : amount };
  });
}
