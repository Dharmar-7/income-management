// Colour ramp for a runway in months, shared by the Safety Net page and the
// Emergency Mode panel: 6+ months = green, 3–6 = amber, under 3 = red.
// The bar is scaled so 6 months reads as "full".
export function runwayTone(months: number | null) {
  if (months == null) return { text: 'text-gray-400', bar: 'bg-gray-300 dark:bg-gray-600', pct: 0 };
  const pct = Math.min(100, (months / 6) * 100);
  if (months >= 6) return { text: 'text-emerald-600 dark:text-emerald-400', bar: 'bg-emerald-500', pct };
  if (months >= 3) return { text: 'text-amber-600 dark:text-amber-400', bar: 'bg-amber-500', pct };
  return { text: 'text-rose-600 dark:text-rose-400', bar: 'bg-rose-500', pct };
}
