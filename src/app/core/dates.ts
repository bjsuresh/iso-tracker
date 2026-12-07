/** Date helpers. Dates are plain strings: YYYY-MM-DD for days, YYYY-MM for months. */

export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (n: number) => String(n).padStart(2, '0');

export function toDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function today(): string {
  return toDay(new Date());
}

export function thisMonth(): string {
  return today().slice(0, 7);
}

export function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return toDay(new Date(y, m - 1, d + n));
}

export function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Months from a to b inclusive (a <= b). */
export function monthRange(a: string, b: string): string[] {
  const out: string[] = [];
  for (let m = a; m <= b && out.length < 240; m = addMonths(m, 1)) out.push(m);
  return out;
}

export function monthLabel(ym: string, long = false): string {
  const [y, m] = ym.split('-').map(Number);
  const name = long
    ? new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long' })
    : MONTH_SHORT[m - 1];
  return `${name} ${y}`;
}

export function periodLabel(from: string, to: string): string {
  if (from === to) return monthLabel(from);
  if (from.slice(0, 4) === to.slice(0, 4)) {
    return `${MONTH_SHORT[Number(from.slice(5)) - 1]}–${monthLabel(to)}`;
  }
  return `${monthLabel(from)} – ${monthLabel(to)}`;
}

/** Week of the month on the form: 0 = 1-7, 1 = 8-14, 2 = 15-21, 3 = 22 to month end. */
export function weekIndex(day: string): number {
  return Math.min(3, Math.floor((Number(day.slice(8, 10)) - 1) / 7));
}

export function weekKey(day: string): string {
  return `${monthOf(day)}#${weekIndex(day)}`;
}

export function weekLabels(ym: string): string[] {
  return ['1-7', '8-14', '15-21', `22-${daysInMonth(ym)}`];
}

export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${WEEKDAY_SHORT[dt.getDay()]} ${d} ${MONTH_SHORT[m - 1]}`;
}

/** dd/mm/yyyy, as on the paper forms. */
export function formDate(day: string | null | undefined): string {
  if (!day) return '';
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
