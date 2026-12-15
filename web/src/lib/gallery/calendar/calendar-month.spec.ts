import {
  bucketMonthCounts,
  bucketYearCounts,
  buildMonthWeeks,
  currentMonth,
  dayKey,
  latestBucketMonth,
  monthKey,
  monthKeyOfDate,
  monthShortName,
  monthTitle,
  parseMonthParam,
  shiftMonth,
  todayKey,
  weekdayLabels,
} from '#lib/gallery/calendar/calendar-month.ts';

describe('calendar month helpers', () => {
  it('builds keys with zero-padded month and day', () => {
    expect(dayKey(2025, 4, 7)).toBe('2025-04-07');
    expect(monthKey({ year: 2025, month: 4 })).toBe('2025-04');
  });

  it('parses ?month=YYYY-MM and rejects everything else', () => {
    expect(parseMonthParam('2015-04')).toEqual({ year: 2015, month: 4 });
    expect(parseMonthParam('2015-13')).toBeNull();
    expect(parseMonthParam('2015-00')).toBeNull();
    expect(parseMonthParam('2015-4')).toBeNull();
    expect(parseMonthParam('')).toBeNull();
    expect(parseMonthParam(null)).toBeNull();
  });

  it('shifts months across year boundaries', () => {
    expect(shiftMonth({ year: 2025, month: 1 }, -1)).toEqual({ year: 2024, month: 12 });
    expect(shiftMonth({ year: 2025, month: 12 }, 1)).toEqual({ year: 2026, month: 1 });
    expect(shiftMonth({ year: 2025, month: 6 }, 0)).toEqual({ year: 2025, month: 6 });
  });

  it('lays April 2015 out Monday-first: the 1st is a Wednesday, five rows', () => {
    const weeks = buildMonthWeeks({ year: 2015, month: 4 });
    expect(weeks.map((week) => week.map((cell) => cell?.day ?? null))).toEqual([
      [null, null, 1, 2, 3, 4, 5],
      [6, 7, 8, 9, 10, 11, 12],
      [13, 14, 15, 16, 17, 18, 19],
      [20, 21, 22, 23, 24, 25, 26],
      [27, 28, 29, 30, null, null, null],
    ]);
  });

  it('lays February 2016 out with the leap day and starts on a Monday', () => {
    const weeks = buildMonthWeeks({ year: 2016, month: 2 });
    expect(weeks[0][0]?.day).toBe(1);
    expect(weeks.at(-1)?.map((cell) => cell?.day ?? null)).toEqual([29, null, null, null, null, null, null]);
  });

  it('can start on Sunday when asked', () => {
    const weeks = buildMonthWeeks({ year: 2015, month: 4 }, 0);
    expect(weeks[0].map((cell) => cell?.day ?? null)).toEqual([null, null, null, 1, 2, 3, 4]);
  });

  it('names the month and weekday columns in the given locale', () => {
    expect(monthTitle({ year: 2025, month: 10 }, 'en-US')).toBe('October 2025');
    expect(weekdayLabels('en-US').length).toBe(7);
    expect(weekdayLabels('en-US')[0]).toBe('Mon');
    expect(weekdayLabels('en-US')[6]).toBe('Sun');
    expect(weekdayLabels('en-US', 0)[0]).toBe('Sun');
  });

  it('takes the latest bucket month, or null when there are no buckets', () => {
    expect(latestBucketMonth(['2015-04-01', '2025-10-10', '2019-01-02'])).toEqual({ year: 2025, month: 10 });
    expect(latestBucketMonth([])).toBeNull();
  });

  it('currentMonth and todayKey follow the local clock', () => {
    const now = new Date(2026, 11, 15, 13, 0);
    expect(currentMonth(now)).toEqual({ year: 2026, month: 12 });
    expect(todayKey(now)).toBe('2026-12-15');
  });

  it('totals memories per year, newest first', () => {
    expect(
      bucketYearCounts([
        { timeBucket: '2015-04-01', count: 2 },
        { timeBucket: '2025-10-10', count: 1 },
        { timeBucket: '2015-05-01', count: 3 },
        { timeBucket: '2024-01-01', count: 4 },
      ]),
    ).toEqual([
      { year: 2025, count: 1 },
      { year: 2024, count: 4 },
      { year: 2015, count: 5 },
    ]);
  });

  it('lists all twelve months of a year, with 0 for the empty ones', () => {
    const buckets = [
      { timeBucket: '2025-10-10', count: 1 },
      { timeBucket: '2025-10-11', count: 2 },
      { timeBucket: '2025-03-01', count: 4 },
      { timeBucket: '2024-03-01', count: 9 },
    ];
    const months = bucketMonthCounts(buckets, 2025);
    expect(months).toHaveLength(12);
    expect(months[2]).toEqual({ month: 3, count: 4 });
    expect(months[9]).toEqual({ month: 10, count: 3 });
    expect(months[0]).toEqual({ month: 1, count: 0 });
    expect(bucketMonthCounts([], 2025).every((month) => month.count === 0)).toBe(true);
  });

  it('shortens month names in the given locale', () => {
    expect(monthShortName(1, 'en-US')).toBe('Jan');
    expect(monthShortName(12, 'en-US')).toBe('Dec');
  });

  it('turns a day filter into its month key', () => {
    expect(monthKeyOfDate('2025-10-10')).toBe('2025-10');
    expect(monthKeyOfDate('2025-13-10')).toBeUndefined();
    expect(monthKeyOfDate('2025-10')).toBeUndefined();
    expect(monthKeyOfDate('')).toBeUndefined();
    expect(monthKeyOfDate(null)).toBeUndefined();
    expect(monthKeyOfDate(undefined)).toBeUndefined();
  });
});
