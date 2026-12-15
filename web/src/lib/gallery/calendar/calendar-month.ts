/**
 * Pure date arithmetic for the album calendar month view.
 *
 * Everything here is UTC on purpose: a calendar cell is a day of a labelled month, not an
 * instant, so it must not shift with the browser's timezone or daylight saving. The keys have
 * the same shape as the `timeBucket` strings the timeline API returns for day buckets
 * (`YYYY-MM-DD`).
 */

export interface CalendarMonth {
  year: number;
  /** 1-12 */
  month: number;
}

export interface CalendarCell {
  /** `YYYY-MM-DD` — matches the timeline's day `timeBucket` */
  key: string;
  /** Day of the month, 1-31 */
  day: number;
}

const pad = (value: number) => String(value).padStart(2, '0');

export const dayKey = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;

export const monthKey = ({ year, month }: CalendarMonth) => `${year}-${pad(month)}`;

/** `?month=YYYY-MM` → a month, or null when absent or malformed. */
export const parseMonthParam = (value: string | null | undefined): CalendarMonth | null => {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? '');
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    return null;
  }

  return { year, month };
};

/** Moves a month by `delta` months (negative = earlier), carrying years. */
export const shiftMonth = ({ year, month }: CalendarMonth, delta: number): CalendarMonth => {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
};

/**
 * The month's weeks, each an array of seven cells. Days outside the month are null, so the first
 * and last rows keep their slots and every row has the same width.
 */
export const buildMonthWeeks = ({ year, month }: CalendarMonth, weekStartsOn = 1): (CalendarCell | null)[][] => {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0 = Sunday
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const leading = (firstWeekday - weekStartsOn + 7) % 7;

  const cells: (CalendarCell | null)[] = Array.from({ length: leading }, () => null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ key: dayKey(year, month, day), day });
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  const weeks: (CalendarCell | null)[][] = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }
  return weeks;
};

/** Month and year in the user's language: "October 2025". */
export const monthTitle = ({ year, month }: CalendarMonth, locale: string) =>
  new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );

const MONDAY = Date.UTC(2024, 0, 1); // 2024-01-01 was a Monday
const DAY_MS = 24 * 60 * 60 * 1000;

/** The seven column headers, starting on the same weekday the grid does. */
export const weekdayLabels = (locale: string, weekStartsOn = 1) => {
  const format = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  return Array.from({ length: 7 }, (_, column) => {
    const offset = weekStartsOn === 0 ? (column + 6) % 7 : column;
    return format.format(new Date(MONDAY + offset * DAY_MS));
  });
};

/** Short month name in the user's language ("Jan"). */
export const monthShortName = (month: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, month - 1, 1)));

/** A `YYYY-MM-DD` day (the day view's `from` filter) → its `YYYY-MM` month key, or undefined. */
export const monthKeyOfDate = (value: string | null | undefined): string | undefined => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) {
    return undefined;
  }
  const month = parseMonthParam(value?.slice(0, 7));
  return month ? monthKey(month) : undefined;
};

/** The most recent month that has a bucket, or null for an empty album. */
export const latestBucketMonth = (timeBuckets: string[]): CalendarMonth | null => {
  let latest: string | undefined;
  for (const value of timeBuckets) {
    if (latest === undefined || value > latest) {
      latest = value;
    }
  }
  return latest === undefined ? null : parseMonthParam(latest.slice(0, 7));
};

/** The month containing `now`, in the browser's own timezone. */
export const currentMonth = (now = new Date()): CalendarMonth => ({
  year: now.getFullYear(),
  month: now.getMonth() + 1,
});

/** Today as a day key, in the browser's own timezone. */
export const todayKey = (now = new Date()) => dayKey(now.getFullYear(), now.getMonth() + 1, now.getDate());

export interface YearCount {
  year: number;
  count: number;
}

export interface MonthCount {
  /** 1-12 */
  month: number;
  count: number;
}

/** Memories per calendar year, newest first — the years the month picker offers. */
export const bucketYearCounts = (buckets: readonly { timeBucket: string; count: number }[]): YearCount[] => {
  const totals = new Map<number, number>();
  for (const bucket of buckets) {
    const month = parseMonthParam(bucket.timeBucket.slice(0, 7));
    if (month) {
      totals.set(month.year, (totals.get(month.year) ?? 0) + bucket.count);
    }
  }

  return [...totals.entries()].sort(([a], [b]) => b - a).map(([year, count]) => ({ year, count }));
};

/** Memories for each of a year's twelve months — a month with none is still listed, at 0. */
export const bucketMonthCounts = (
  buckets: readonly { timeBucket: string; count: number }[],
  year: number,
): MonthCount[] => {
  const totals = new Map<number, number>();
  for (const bucket of buckets) {
    const month = parseMonthParam(bucket.timeBucket.slice(0, 7));
    if (month?.year === year) {
      totals.set(month.month, (totals.get(month.month) ?? 0) + bucket.count);
    }
  }

  return Array.from({ length: 12 }, (_, index) => ({ month: index + 1, count: totals.get(index + 1) ?? 0 }));
};
