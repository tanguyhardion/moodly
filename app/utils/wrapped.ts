import type { CalculatedMetricConfig, DailyEntry, LocationValue, MetricConfig, NumberMetricConfig, SliderMetricConfig } from '~/types';
import { moodLevel, type MoodLevel } from '~/utils/moodColors';
import { parseLocalDateString } from '~/utils/helpers';
import { minsToTime, timeToMins } from '~/utils/statsMath';
import { improvement, rangeShare, scaleSteps } from '~/shared/scale';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

/** Minimum mood readings for a month or weekday to count as "best", so one great day doesn't win. */
const MIN_SAMPLES = 3;
/** A month needs about a week of readings to be called the best or toughest. */
const MIN_MONTH_SAMPLES = 7;
/** Minimum days on each side before a habit or place is said to lift your mood. */
const MIN_BOOST_SAMPLES = 5;
/** Smallest lift worth listing, as a share of the main metric's range. */
const MIN_BOOST_SHARE = 0.04;
/** Color levels that count as a good day (4 = Good, 5 = Great). */
const GOOD_LEVEL: MoodLevel = 4;

/** A run of consecutive days, with every date in it. */
export interface Stretch {
  start: string;
  end: string;
  dates: string[];
}

export interface DayValue {
  date: string;
  value: number;
}

export interface GroupStat {
  /** Month index 0–11 or weekday 0 (Sunday)–6 */
  key: number;
  avg: number | null;
  dates: string[];
}

export interface CountStat {
  label: string;
  icon?: string;
  color?: string;
  count: number;
  dates: string[];
  /** Average mood on these days */
  avgMood: number | null;
}

export interface Boost {
  label: string;
  icon?: string;
  kind: 'habit' | 'place';
  /** How much better the main metric was on these days than on the others (positive = better, whatever its direction) */
  delta: number;
  withAvg: number;
  dates: string[];
}

export interface NumberStat {
  metric: MetricConfig;
  avg: number;
  min: DayValue;
  max: DayValue;
  dates: string[];
}

export interface TimeStat {
  metric: MetricConfig;
  avg: string;
  earliest: { date: string; time: string };
  latest: { date: string; time: string };
  dates: string[];
}

export interface JournalStat {
  label: string;
  words: number;
  dates: string[];
  longest: { date: string; words: number };
}

export interface WrappedStats {
  year: number;
  daysLogged: number;
  /** Days of the year so far (all 365/366 for a past year) */
  daysInYear: number;
  loggedDates: string[];
  firstDate: string | null;
  longestStreak: Stretch | null;
  avgMood: number | null;
  /** Share of mood readings at each level, 1 (low) to 5 (high) */
  moodShare: Record<MoodLevel, number>;
  /** Dates at each mood level */
  moodDates: Record<MoodLevel, string[]>;
  months: GroupStat[];
  /** Monday first */
  weekdays: GroupStat[];
  bestMonth: GroupStat | null;
  hardestMonth: GroupStat | null;
  bestWeekday: GroupStat | null;
  /** The least good value that still counts as a good day: "this or more", or "this or less" when lower is better */
  goodThreshold: number | null;
  longestGoodStretch: Stretch | null;
  /** Every day at the year's best value of the main metric, newest first */
  bestDays: DayValue[];
  topPlaces: CountStat[];
  topHabits: CountStat[];
  boosts: Boost[];
  numbers: NumberStat[];
  times: TimeStat[];
  journal: JournalStat | null;
}

const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const daysBetween = (a: string, b: string) =>
  Math.round((parseLocalDateString(b).getTime() - parseLocalDateString(a).getTime()) / 86_400_000);

/** Longest run of consecutive days. Dates must be sorted ascending and unique. */
export function longestStretch(dates: string[]): Stretch | null {
  let best: string[] = [];
  let run: string[] = [];
  for (const date of dates) {
    run = run.length && daysBetween(run[run.length - 1]!, date) === 1 ? [...run, date] : [date];
    if (run.length > best.length) best = run;
  }
  return best.length ? { start: best[0]!, end: best[best.length - 1]!, dates: best } : null;
}

function pushTo<K>(map: Map<K, string[]>, key: K, date: string) {
  const list = map.get(key);
  if (list) list.push(date);
  else map.set(key, [date]);
}

/** Circular mean of clock times, so 23:30 and 00:30 average to midnight rather than noon. */
function timeStats(points: { date: string; mins: number }[]) {
  const angle = (m: number) => (m / 1440) * 2 * Math.PI;
  const sin = points.reduce((a, p) => a + Math.sin(angle(p.mins)), 0);
  const cos = points.reduce((a, p) => a + Math.cos(angle(p.mins)), 0);
  const mean = ((Math.atan2(sin, cos) / (2 * Math.PI)) * 1440 + 1440) % 1440;
  // Earliest and latest relative to the usual time, again across midnight
  const offset = (m: number) => ((m - mean + 2160) % 1440) - 720;
  const sorted = [...points].sort((a, b) => offset(a.mins) - offset(b.mins));
  return { mean, earliest: sorted[0]!, latest: sorted[sorted.length - 1]! };
}

export function computeWrapped(
  year: number,
  allEntries: DailyEntry[],
  metrics: MetricConfig[],
  /** The user's main metric; "mood" below means its readings, whatever it measures. */
  mood: SliderMetricConfig | null,
): WrappedStats {
  const entries = allEntries
    .filter(e => e.date.startsWith(`${year}-`))
    .sort((a, b) => a.date.localeCompare(b.date));

  const now = new Date();
  const yearDays = new Date(year, 1, 29).getMonth() === 1 ? 366 : 365;
  const daysInYear = year < now.getFullYear()
    ? yearDays
    : Math.floor((now.getTime() - new Date(year, 0, 1).getTime()) / 86_400_000) + 1;

  // --- Mood ---
  const moodByDate = new Map<string, number>();
  if (mood) {
    for (const e of entries) {
      const v = e.data[mood.id];
      if (typeof v === 'number') moodByDate.set(e.date, v);
    }
  }
  const readings = [...moodByDate].map(([date, value]) => ({ date, value }));
  const moodAvgOf = (dates: string[]) => avg(dates.flatMap(d => (moodByDate.has(d) ? [moodByDate.get(d)!] : [])));

  const moodShare = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<MoodLevel, number>;
  const moodDates = { 1: [], 2: [], 3: [], 4: [], 5: [] } as Record<MoodLevel, string[]>;
  const byMonth = new Map<number, string[]>();
  const byWeekday = new Map<number, string[]>();
  for (const r of readings) {
    const level = moodLevel(r.value, mood!);
    moodShare[level] += 1 / readings.length;
    moodDates[level].push(r.date);
    const d = parseLocalDateString(r.date);
    pushTo(byMonth, d.getMonth(), r.date);
    pushTo(byWeekday, d.getDay(), r.date);
  }

  const group = (map: Map<number, string[]>, key: number): GroupStat => {
    const dates = map.get(key) ?? [];
    return { key, avg: moodAvgOf(dates), dates };
  };
  const months = MONTHS.map((_, i) => group(byMonth, i));
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map(i => group(byWeekday, i));
  const byAvg = (groups: GroupStat[], min: number) =>
    groups.filter(g => g.avg !== null && g.dates.length >= min).sort((a, b) => improvement(b.avg! - a.avg!, mood));
  const rankedMonths = byAvg(months, MIN_MONTH_SAMPLES);
  const bestMonth = rankedMonths[0] ?? null;
  const hardestMonth = rankedMonths.length > 1 ? rankedMonths[rankedMonths.length - 1]! : null;

  const isGood = (value: number) => !!mood && moodLevel(value, mood) >= GOOD_LEVEL;
  // Good values sit at the scale's best end, so the threshold is the good value nearest the worst end
  const goodValues = mood ? scaleSteps(mood).filter(isGood) : [];
  const goodThreshold = goodValues.length ? (mood!.lowerIsBetter ? goodValues[goodValues.length - 1]! : goodValues[0]!) : null;

  const topValue = readings.reduce<number | null>((best, r) => (best === null || improvement(r.value - best, mood) > 0 ? r.value : best), null);
  const bestDays = readings.filter(r => r.value === topValue).reverse();

  // --- Places, habits and the rest of the metrics ---
  const placeDates = new Map<string, string[]>();
  const numbers: NumberStat[] = [];
  const times: TimeStat[] = [];
  const habits: CountStat[] = [];
  let journal: JournalStat | null = null;

  for (const m of metrics) {
    if (m.type === 'location') {
      for (const e of entries) {
        const v = e.data[m.id] as LocationValue | null | undefined;
        const name = v && typeof v === 'object' ? v.name?.split(',')[0]?.trim() : '';
        if (name) pushTo(placeDates, name, e.date);
      }
    } else if (m.type === 'checkbox') {
      const dates = entries.filter(e => e.data[m.id] === true).map(e => e.date);
      if (dates.length) habits.push({ label: m.label, icon: m.icon, color: m.color, count: dates.length, dates, avgMood: moodAvgOf(dates) });
    } else if ((m.type === 'slider' && m.id !== mood?.id) || m.type === 'number' || m.type === 'calculated') {
      const points = entries.flatMap(e => {
        const v = e.data[m.id];
        return typeof v === 'number' && !isNaN(v) ? [{ date: e.date, value: v }] : [];
      });
      if (points.length >= MIN_SAMPLES) {
        numbers.push({
          metric: m,
          avg: avg(points.map(p => p.value))!,
          min: points.reduce((a, p) => (p.value < a.value ? p : a)),
          max: points.reduce((a, p) => (p.value > a.value ? p : a)),
          dates: points.map(p => p.date),
        });
      }
    } else if (m.type === 'time') {
      const points = entries.flatMap(e => {
        const v = e.data[m.id];
        return typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v) ? [{ date: e.date, mins: timeToMins(v) }] : [];
      });
      if (points.length >= MIN_SAMPLES) {
        const { mean, earliest, latest } = timeStats(points);
        times.push({
          metric: m,
          avg: minsToTime(mean),
          earliest: { date: earliest.date, time: minsToTime(earliest.mins) },
          latest: { date: latest.date, time: minsToTime(latest.mins) },
          dates: points.map(p => p.date),
        });
      }
    } else if (m.type === 'text') {
      const notes = entries.flatMap(e => {
        const v = e.data[m.id];
        const words = typeof v === 'string' ? v.trim().split(/\s+/).filter(Boolean).length : 0;
        return words ? [{ date: e.date, words }] : [];
      });
      // Several text metrics add up into one journal
      if (notes.length) {
        const longest = notes.reduce((a, n) => (n.words > a.words ? n : a));
        const prev = journal as JournalStat | null;
        journal = {
          label: prev ? 'notes' : m.label.toLowerCase(),
          words: (prev?.words ?? 0) + notes.reduce((a, n) => a + n.words, 0),
          dates: [...new Set([...(prev?.dates ?? []), ...notes.map(n => n.date)])].sort(),
          longest: prev && prev.longest.words >= longest.words ? prev.longest : longest,
        };
      }
    }
  }

  const topPlaces: CountStat[] = [...placeDates]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 5)
    .map(([label, dates]) => ({ label, count: dates.length, dates, avgMood: moodAvgOf(dates) }));
  const topHabits = [...habits].sort((a, b) => b.count - a.count).slice(0, 5);

  // --- What lifted your mood: days with a habit or place vs. the days without ---
  const boosts: Boost[] = [];
  if (mood && readings.length >= MIN_BOOST_SAMPLES * 2) {
    const minDelta = rangeShare(mood, MIN_BOOST_SHARE, 0);
    const consider = (label: string, kind: Boost['kind'], dates: string[], icon?: string) => {
      const set = new Set(dates);
      const withV = readings.filter(r => set.has(r.date)).map(r => r.value);
      const withoutV = readings.filter(r => !set.has(r.date)).map(r => r.value);
      if (withV.length < MIN_BOOST_SAMPLES || withoutV.length < MIN_BOOST_SAMPLES) return;
      const delta = improvement(avg(withV)! - avg(withoutV)!, mood);
      if (delta > minDelta) boosts.push({ label, icon, kind, delta, withAvg: avg(withV)!, dates });
    };
    for (const h of habits) consider(h.label, 'habit', h.dates, h.icon);
    for (const [name, dates] of placeDates) consider(name, 'place', dates, 'solar:map-point-bold');
    boosts.sort((a, b) => b.delta - a.delta).splice(4);
  }

  const loggedDates = entries.map(e => e.date);
  return {
    year,
    daysLogged: entries.length,
    daysInYear,
    loggedDates,
    firstDate: loggedDates[0] ?? null,
    longestStreak: longestStretch(loggedDates),
    avgMood: avg(readings.map(r => r.value)),
    moodShare,
    moodDates,
    months,
    weekdays,
    bestMonth,
    hardestMonth,
    bestWeekday: byAvg(weekdays, MIN_SAMPLES)[0] ?? null,
    goodThreshold,
    longestGoodStretch: mood ? longestStretch(readings.filter(r => isGood(r.value)).map(r => r.date)) : null,
    bestDays,
    topPlaces,
    topHabits,
    boosts,
    numbers,
    times,
    journal,
  };
}

/** A metric value with its unit, rounded for display: "7.4 h", "3.2/5", "12 kg". */
export function formatMetricNumber(v: number, metric: MetricConfig): string {
  const r = Math.round(v * 10) / 10;
  if (metric.type === 'calculated') return `${r} ${(metric as CalculatedMetricConfig).formula.unit === 'hours' ? 'h' : 'min'}`;
  if (metric.type === 'slider') return `${r}/${(metric as SliderMetricConfig).max}`;
  const unit = (metric as NumberMetricConfig).unit;
  return unit ? `${r} ${unit}` : String(r);
}
