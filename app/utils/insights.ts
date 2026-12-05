import type { DailyEntry, MetricConfig, SliderMetricConfig, LocationValue } from '~/types';
import { fmtNum } from '~/utils/insightUtils';
import { getCurrentDateString, parseLocalDateString } from '~/utils/helpers';
import { fmtShortDate, getNumericVals, linearSlope, pearson } from '~/utils/statsMath';
import { toneOf } from '~/utils/insightUtils';
import { WEEKDAYS } from '~/utils/wrapped';
import { direction, goodness, improvement, metricRange, rangeShare, scaleSteps } from '~/shared/scale';

// Pure insight calculations for the insights page. `useInsightsData` wires these to reactive state.
// `filtered` is always the current period's entries sorted by date ascending.
//
// Nothing here assumes a scale or a direction: "better" always goes through the metric's
// `lowerIsBetter`, and thresholds are shares of the metric's range (see `rangeShare`), with
// a fallback in the metric's own units for numbers that have no bounded range. The shares
// were derived from the thresholds tuned for 1–5 scales (e.g. 0.3 points = 0.075 of a 4-point range).

/** Smallest change per day for a forecast to count as moving. */
const DAILY_DRIFT = { share: 0.025, fallback: 0.1 };
/** Smallest difference worth calling out. */
const NOTABLE = { share: 0.075, fallback: 0.3 };
/** A difference large enough to point at (weather, best vs worst condition). */
const CLEAR = { share: 0.125, fallback: 0.5 };
/** A difference between places worth recommending a place. */
const LARGE = { share: 0.25, fallback: 1 };
/** A difference large enough to call significant. */
export const SIGNIFICANT = { share: 0.375, fallback: 1.5 };
/** Values at or beyond this share of the way to the scale's best end count as "high" days. */
const HIGH_GOODNESS = 0.75;

type Threshold = { share: number; fallback: number };
/** A threshold in the metric's own units. */
export const thresholdFor = (metric: MetricConfig | null | undefined, t: Threshold) => rangeShare(metric, t.share, t.fallback);

/** True when `a` is a better value than `b` for this metric. */
const isBetter = (a: number, b: number, metric: MetricConfig | null) => improvement(a - b, metric) > 0;

/** The best of `items` by `value`, following the metric's direction. */
function bestBy<T>(items: T[], value: (item: T) => number, metric: MetricConfig | null): T | undefined {
  return items.reduce<T | undefined>((best, item) => (best === undefined || isBetter(value(item), value(best), metric) ? item : best), undefined);
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface TrendItem {
  metricId: string;
  label: string;
  icon: string;
  color: string;
  direction: 'up' | 'down' | 'flat';
  /** Whether the trend is an improvement (1), a decline (-1) or flat (0), given the metric's direction. */
  tone: -1 | 0 | 1;
  summary: string;
}

export interface CorrelationPair {
  key: string;
  labelA: string;
  labelB: string;
  r: number;
  /** 1 when the two tend to be good together, -1 when one is good while the other is bad. */
  tone: -1 | 0 | 1;
}

export interface TriggerItem {
  metricId: string;
  label: string;
  icon: string;
  color: string;
  avgWhenChecked: number;
  avgWhenUnchecked: number;
  delta: number;
}

export interface ImpactMetric {
  metricId: string;
  label: string;
  icon: string;
  color: string;
  r: number;
  /** 1 when this metric being good goes with the primary metric being good. */
  tone: -1 | 0 | 1;
}

export interface AchievementItem {
  key: string;
  icon: string;
  iconBg: string;
  iconColor: string;
  title: string;
  description: string;
}

export interface PredictionData {
  value: number;
  low: number;
  high: number;
  direction: 'up' | 'down' | 'flat';
  basedOn: number;
}

export interface RecommendationItem {
  key: string;
  icon: string;
  iconBg: string;
  iconColor: string;
  title: string;
  description: string;
}

export interface ComparisonDataItem {
  metricId: string;
  label: string;
  icon: string;
  color: string;
  currentFmt: string;
  prevFmt: string;
  delta: number;
  deltaFmt: string;
  /** Whether the change is an improvement (1), worse (-1) or flat (0), given the metric's direction. */
  tone: -1 | 0 | 1;
}

export interface LocationInsightItem {
  metricId: string;
  metricLabel: string;
  icon: string;
  color: string;
  places: { name: string; count: number; avgMood: number | null }[];
}

export interface WeatherInsightItem {
  condition: string;
  icon: string;
  count: number;
  avgMood: number | null;
  avgTemp: number | null;
}

export interface WeatherMoodCorrelation {
  hasData: boolean;
  tempCorrelation: number | null;
  bestWeather: { condition: string; avgMood: number } | null;
  worstWeather: { condition: string; avgMood: number } | null;
  summary: string | null;
}

export interface HabitEffectItem {
  habitId: string;
  habitLabel: string;
  habitIcon: string;
  habitColor: string;
  metricId: string;
  metricLabel: string;
  metricIcon: string;
  metricColor: string;
  day1Avg: number;
  day2Avg: number;
  day3Avg: number;
  baselineAvg: number;
  day1Delta: number;
  day2Delta: number;
  day3Delta: number;
  strongestDay: 1 | 2 | 3;
  strongestEffect: number;
}

export interface DayOfWeekInfo {
  hasData: boolean;
  bestDay: string;
  worstDay: string;
  bestVal: number;
  worstVal: number;
}

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** "Thu" -> "Thursdays", for sentences. */
const pluralDay = (day: string) => WEEKDAYS[DAY_NAMES.indexOf(day as (typeof DAY_NAMES)[number])] ?? day;

/** Numeric value of the primary metric on an entry, or null. */
function primaryValue(entry: DailyEntry, pm: MetricConfig | null): number | null {
  if (!pm) return null;
  const v = entry.data[pm.id];
  return typeof v === 'number' ? v : null;
}

// ── Day of Week ────────────────────────────────────────────────────────────────

export function computeDayOfWeekChartData(filtered: DailyEntry[], pm: MetricConfig | null): { v: number }[] {
  if (!pm) return [];
  const buckets: number[][] = Array.from({ length: 7 }, () => []);
  for (const entry of filtered) {
    const dayIdx = new Date(entry.date + 'T00:00:00').getDay();
    const v = entry.data[pm.id];
    if (typeof v === 'number') buckets[dayIdx]!.push(v);
  }
  return DAY_NAMES.map((_, i) => ({
    v: buckets[i]!.length
      ? Math.round((buckets[i]!.reduce((a, b) => a + b, 0) / buckets[i]!.length) * 10) / 10
      : 0,
  }));
}

export function computeDayOfWeekInfo(chartData: { v: number }[], pm: MetricConfig | null): DayOfWeekInfo {
  const withData = chartData.map((d, i) => ({ v: d.v, day: DAY_NAMES[i]! })).filter(d => d.v > 0);
  if (withData.length < 3) return { hasData: false, bestDay: '', worstDay: '', bestVal: 0, worstVal: 0 };
  const best = bestBy(withData, d => d.v, pm)!;
  const worst = bestBy(withData, d => -d.v, pm)!;
  return { hasData: true, bestDay: best.day, worstDay: worst.day, bestVal: best.v, worstVal: worst.v };
}

// ── Trends ─────────────────────────────────────────────────────────────────────

export function computeTrends(numericMetrics: MetricConfig[], filtered: DailyEntry[]): TrendItem[] {
  return numericMetrics.flatMap(m => {
    const vals = getNumericVals(m.id, filtered);
    if (vals.length < 5) return [];
    const slope = linearSlope(vals.map(p => p.v));
    const range = Math.max(...vals.map(p => p.v)) - Math.min(...vals.map(p => p.v)) || 1;
    const direction: 'up' | 'down' | 'flat' =
      slope / range > 0.02 ? 'up' : slope / range < -0.02 ? 'down' : 'flat';
    const slopeAbs = Math.round(Math.abs(slope) * 10) / 10;
    return [{
      metricId: m.id,
      label: m.label,
      icon: m.icon ?? '',
      color: m.color ?? 'var(--primary)',
      direction,
      tone: direction === 'flat' ? 0 : toneOf(slope, m),
      summary: direction === 'up' ? `+${slopeAbs}/day` : direction === 'down' ? `-${slopeAbs}/day` : 'stable',
    }];
  });
}

// ── Correlations ───────────────────────────────────────────────────────────────

export function computeCorrelations(numericMetrics: MetricConfig[], filtered: DailyEntry[]): CorrelationPair[] {
  if (numericMetrics.length < 2) return [];
  const pairs: CorrelationPair[] = [];
  for (let i = 0; i < numericMetrics.length; i++) {
    for (let j = i + 1; j < numericMetrics.length; j++) {
      const mA = numericMetrics[i]!;
      const mB = numericMetrics[j]!;
      const valsA = getNumericVals(mA.id, filtered);
      const dateMapB = new Map(getNumericVals(mB.id, filtered).map(p => [p.date, p.v]));
      const paired = valsA.filter(p => dateMapB.has(p.date));
      if (paired.length < 5) continue;
      const r = pearson(paired.map(p => p.v), paired.map(p => dateMapB.get(p.date)!));
      if (Math.abs(r) >= 0.3) {
        const tone = toneOf(r * direction(mA) * direction(mB));
        pairs.push({ key: `${mA.id}-${mB.id}`, labelA: mA.label, labelB: mB.label, r: Math.round(r * 100) / 100, tone });
      }
    }
  }
  return pairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 5);
}

// ── Triggers ───────────────────────────────────────────────────────────────────

export function computeTriggers(
  checkboxMetrics: MetricConfig[],
  filtered: DailyEntry[],
  pm: MetricConfig | null,
): TriggerItem[] {
  if (!pm) return [];
  return checkboxMetrics
    .flatMap(m => {
      const checkedMoods: number[] = [];
      const uncheckedMoods: number[] = [];
      for (const entry of filtered) {
        const mood = entry.data[pm.id];
        if (typeof mood !== 'number') continue;
        if (entry.data[m.id] === true) checkedMoods.push(mood);
        else uncheckedMoods.push(mood);
      }
      if (checkedMoods.length < 2 || uncheckedMoods.length < 2) return [];
      const avgChecked = checkedMoods.reduce((a, b) => a + b, 0) / checkedMoods.length;
      const avgUnchecked = uncheckedMoods.reduce((a, b) => a + b, 0) / uncheckedMoods.length;
      return [{
        metricId: m.id,
        label: m.label,
        icon: m.icon ?? '',
        color: m.color ?? 'var(--primary)',
        avgWhenChecked: Math.round(avgChecked * 10) / 10,
        avgWhenUnchecked: Math.round(avgUnchecked * 10) / 10,
        delta: Math.round((avgChecked - avgUnchecked) * 10) / 10,
      }];
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

// ── Most Impactful Metrics ─────────────────────────────────────────────────────

export function computeImpactMetrics(
  numericMetrics: MetricConfig[],
  filtered: DailyEntry[],
  pm: MetricConfig | null,
): ImpactMetric[] {
  if (!pm) return [];
  const primaryVals = getNumericVals(pm.id, filtered);
  if (primaryVals.length < 5) return [];
  const dateMap = new Map(primaryVals.map(p => [p.date, p.v]));
  return numericMetrics
    .filter(m => m.id !== pm.id)
    .flatMap(m => {
      const vals = getNumericVals(m.id, filtered);
      const paired = vals.filter(p => dateMap.has(p.date));
      if (paired.length < 5) return [];
      const r = pearson(paired.map(p => p.v), paired.map(p => dateMap.get(p.date)!));
      if (Math.abs(r) < 0.15) return [];
      const tone = toneOf(r * direction(m) * direction(pm));
      return [{ metricId: m.id, label: m.label, icon: m.icon ?? '', color: m.color ?? 'var(--primary)', r: Math.round(r * 100) / 100, tone }];
    })
    .sort((a, b) => Math.abs(b.r) - Math.abs(a.r))
    .slice(0, 6);
}

// ── Notable Achievements ────────────────────────────────────────────────────────

export function computeAchievements(entries: DailyEntry[], pm: MetricConfig | null): AchievementItem[] {
  const list: AchievementItem[] = [];
  if (!pm) return list;

  const allVals = getNumericVals(pm.id, entries);
  if (!allVals.length) return list;

  const allNums = allVals.map(p => p.v);
  // "Best" follows the metric's direction: the highest value, or the lowest when lower is better
  const record = bestBy(allVals, p => p.v, pm)!;
  const recordHigh = record.v;
  const recordHighDate = record.date;

  list.push({
    key: 'record-high',
    icon: 'solar:cup-star-bold',
    iconBg: 'rgba(212, 175, 55, 0.12)',
    iconColor: 'var(--gold)',
    title: 'Personal Best',
    description: `${pm.label}: ${fmtNum(recordHigh, pm)}${recordHighDate ? ' on ' + fmtShortDate(recordHighDate) : ''}`,
  });

  if (allVals.length >= 7) {
    const weeks = Array.from({ length: allVals.length - 6 }, (_, i) => {
      const window = allVals.slice(i, i + 7);
      return { avg: window.reduce((a, b) => a + b.v, 0) / 7, start: window[0]!.date };
    });
    const bestWeek = bestBy(weeks, w => w.avg, pm);
    if (bestWeek) {
      const { avg: bestWeekAvg, start: bestWeekStart } = bestWeek;
      list.push({
        key: 'best-week',
        icon: 'solar:stars-bold',
        iconBg: 'rgba(255, 159, 67, 0.12)',
        iconColor: 'var(--orange)',
        title: 'Best 7-Day Period',
        description: `Avg ${fmtNum(bestWeekAvg, pm)} starting ${fmtShortDate(bestWeekStart)}`,
      });
    }
  }

  if (allVals.length >= 20) {
    const byMonth: Record<string, number[]> = {};
    for (const p of allVals) {
      const month = p.date.slice(0, 7);
      if (!byMonth[month]) byMonth[month] = [];
      byMonth[month].push(p.v);
    }
    const months = Object.entries(byMonth)
      .filter(([, vals]) => vals.length >= 5)
      .map(([month, vals]) => ({ month, avg: vals.reduce((a, b) => a + b, 0) / vals.length }));
    const best = bestBy(months, m => m.avg, pm);
    if (best) {
      const { month: bestMonth, avg: bestMonthAvg } = best;
      const [y, mo] = bestMonth.split('-');
      const monthName = new Date(parseInt(y!), parseInt(mo!) - 1, 1)
        .toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      list.push({
        key: 'best-month',
        icon: 'solar:calendar-mark-bold',
        iconBg: 'rgba(16, 185, 129, 0.12)',
        iconColor: 'var(--success)',
        title: 'Best Month',
        description: `${monthName}: avg ${fmtNum(bestMonthAvg, pm)}`,
      });
    }
  }

  if (allVals.length >= 5) {
    const avg = allNums.reduce((a, b) => a + b, 0) / allNums.length;
    const std = Math.sqrt(allNums.reduce((s, v) => s + (v - avg) ** 2, 0) / allNums.length);
    // A "high" day: near the best end of a bounded scale, else half a deviation better than average
    const range = metricRange(pm);
    const bounded = pm as SliderMetricConfig;
    const rawThreshold = range == null
      ? avg + std * 0.5 * direction(pm)
      : direction(pm) > 0 ? bounded.min + range * HIGH_GOODNESS : bounded.max - range * HIGH_GOODNESS;
    const reaches = (v: number, t: number) => !isBetter(t, v, pm);
    // On a scale, show the least good value that qualifies ("≥ 8/10", not "≥ 7.8/10")
    const qualifyingSteps = pm.type === 'slider' ? scaleSteps(pm).filter(v => reaches(v, rawThreshold)) : [];
    const threshold = qualifyingSteps.length ? bestBy(qualifyingSteps, v => -v, pm)! : rawThreshold;
    const isHigh = (v: number) => reaches(v, threshold);
    let streak = 0;
    let maxStreak = 0;
    for (const p of allVals) {
      if (isHigh(p.v)) { streak++; maxStreak = Math.max(maxStreak, streak); }
      else streak = 0;
    }
    if (maxStreak >= 3) {
      list.push({
        key: 'high-streak',
        icon: 'solar:fire-bold',
        iconBg: 'rgba(245, 87, 108, 0.12)',
        iconColor: 'var(--fire)',
        title: `${maxStreak}-Day High Streak`,
        description: `${maxStreak} consecutive days with ${pm.label} ${direction(pm) > 0 ? '≥' : '≤'} ${fmtNum(threshold, pm)}`,
      });
    }
  }

  return list;
}

// ── Prediction ──────────────────────────────────────────────────────────────────

export function computePrediction(filtered: DailyEntry[], pm: MetricConfig | null): PredictionData | null {
  if (!pm) return null;
  const vals = getNumericVals(pm.id, filtered);
  if (vals.length < 7) return null;

  const recent = vals.slice(-14);
  const nums = recent.map(p => p.v);
  const slope = linearSlope(nums);
  // Extrapolate the fitted trend line one step ahead rather than the last (noisy) value
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  let predicted = mean + slope * (nums.length - (nums.length - 1) / 2);

  const sliderMin = (pm as SliderMetricConfig).min ?? 0;
  const sliderMax = (pm as SliderMetricConfig).max;
  if (pm.type === 'slider' && sliderMax != null) {
    predicted = Math.max(sliderMin, Math.min(sliderMax, predicted));
  }

  const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
  const std = Math.sqrt(nums.reduce((s, v) => s + (v - avg) ** 2, 0) / nums.length);
  const low = Math.round(Math.max(sliderMin, predicted - std) * 10) / 10;
  const high = sliderMax != null
    ? Math.round(Math.min(sliderMax, predicted + std) * 10) / 10
    : Math.round((predicted + std) * 10) / 10;

  return {
    value: Math.round(predicted * 10) / 10,
    low,
    high,
    direction: Math.abs(slope) <= thresholdFor(pm, DAILY_DRIFT) ? 'flat' : slope > 0 ? 'up' : 'down',
    basedOn: recent.length,
  };
}

// ── Comparison ──────────────────────────────────────────────────────────────────

export function computeComparison(
  numericMetrics: MetricConfig[],
  filtered: DailyEntry[],
  previous: DailyEntry[],
  periodDays: number,
): ComparisonDataItem[] {
  if (periodDays === 0) return [];
  return numericMetrics.flatMap(m => {
    const curVals = getNumericVals(m.id, filtered);
    const prevVals = getNumericVals(m.id, previous);
    if (!curVals.length || !prevVals.length) return [];
    const curAvg = curVals.reduce((s, p) => s + p.v, 0) / curVals.length;
    const prevAvg = prevVals.reduce((s, p) => s + p.v, 0) / prevVals.length;
    const delta = Math.round((curAvg - prevAvg) * 10) / 10;
    return [{
      metricId: m.id,
      label: m.label,
      icon: m.icon ?? '',
      color: m.color ?? 'var(--primary)',
      currentFmt: fmtNum(Math.round(curAvg * 10) / 10, m),
      prevFmt: fmtNum(Math.round(prevAvg * 10) / 10, m),
      delta,
      deltaFmt: fmtNum(Math.abs(delta), m),
      tone: toneOf(delta, m),
    }];
  });
}

// ── Location Insights ───────────────────────────────────────────────────────────

export function computeLocationInsights(
  locationMetrics: MetricConfig[],
  filtered: DailyEntry[],
  pm: MetricConfig | null,
): LocationInsightItem[] {
  return locationMetrics
    .map(m => {
      const filled = filtered
        .filter(e => e.data[m.id] != null && typeof e.data[m.id] === 'object')
        .map(e => {
          const loc = e.data[m.id] as LocationValue;
          const mood = primaryValue(e, pm);
          return { name: loc.name, mood, weather: loc.weather };
        });

      const counts: Record<string, { count: number; moods: number[] }> = {};
      for (const entry of filled) {
        if (!counts[entry.name]) counts[entry.name] = { count: 0, moods: [] };
        counts[entry.name]!.count++;
        if (entry.mood !== null) counts[entry.name]!.moods.push(entry.mood);
      }

      const places = Object.entries(counts)
        .map(([name, data]) => ({
          name,
          count: data.count,
          avgMood: data.moods.length
            ? Math.round(data.moods.reduce((a, b) => a + b, 0) / data.moods.length * 10) / 10
            : null,
        }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6);

      return { metricId: m.id, metricLabel: m.label, icon: m.icon ?? '', color: m.color ?? 'var(--primary)', places };
    })
    .filter(l => l.places.length > 0);
}

// ── Weather Insights ────────────────────────────────────────────────────────────

export function computeWeatherInsights(
  locationMetrics: MetricConfig[],
  filtered: DailyEntry[],
  pm: MetricConfig | null,
): WeatherInsightItem[] {
  // Collect all weather data from location metrics
  const weatherEntries: { condition: string; icon: string; temp: number | null; mood: number | null }[] = [];

  for (const m of locationMetrics) {
    for (const e of filtered) {
      const loc = e.data[m.id] as LocationValue | null;
      if (loc?.weather) {
        const mood = primaryValue(e, pm);
        weatherEntries.push({
          condition: loc.weather.condition,
          icon: loc.weather.icon,
          temp: loc.weather.temperature,
          mood,
        });
      }
    }
  }

  if (weatherEntries.length === 0) return [];

  // Group by condition
  const byCondition: Record<string, { icon: string; temps: number[]; moods: number[] }> = {};
  for (const entry of weatherEntries) {
    if (!byCondition[entry.condition]) {
      byCondition[entry.condition] = { icon: entry.icon, temps: [], moods: [] };
    }
    if (entry.temp !== null) byCondition[entry.condition]!.temps.push(entry.temp);
    if (entry.mood !== null) byCondition[entry.condition]!.moods.push(entry.mood);
  }

  return Object.entries(byCondition)
    .map(([condition, data]) => ({
      condition,
      icon: data.icon,
      count: data.temps.length || data.moods.length,
      avgMood: data.moods.length
        ? Math.round(data.moods.reduce((a, b) => a + b, 0) / data.moods.length * 10) / 10
        : null,
      avgTemp: data.temps.length
        ? Math.round(data.temps.reduce((a, b) => a + b, 0) / data.temps.length)
        : null,
    }))
    .sort((a, b) => b.count - a.count);
}

export function computeWeatherMoodCorrelation(
  locationMetrics: MetricConfig[],
  filtered: DailyEntry[],
  pm: MetricConfig | null,
): WeatherMoodCorrelation {
  // Collect all weather-mood pairs
  const pairs: { temp: number; mood: number; condition: string }[] = [];

  for (const m of locationMetrics) {
    for (const e of filtered) {
      const loc = e.data[m.id] as LocationValue | null;
      if (loc?.weather && pm) {
        const mood = typeof e.data[pm.id] === 'number'
          ? e.data[pm.id] as number
          : null;
        if (mood !== null && loc.weather.temperature !== null) {
          pairs.push({
            temp: loc.weather.temperature,
            mood,
            condition: loc.weather.condition,
          });
        }
      }
    }
  }

  if (pairs.length < 3) {
    return { hasData: false, tempCorrelation: null, bestWeather: null, worstWeather: null, summary: null };
  }

  // Temperature-mood correlation
  const temps = pairs.map(p => p.temp);
  const moods = pairs.map(p => p.mood);
  const tempCorr = pearson(temps, moods);

  // Best/worst weather by mood
  const byCondition: Record<string, number[]> = {};
  for (const p of pairs) {
    if (!byCondition[p.condition]) byCondition[p.condition] = [];
    byCondition[p.condition]!.push(p.mood);
  }

  const conditionAvgs = Object.entries(byCondition)
    .filter(([_, moods]) => moods.length >= 2)
    .map(([condition, moods]) => ({
      condition,
      avgMood: moods.reduce((a, b) => a + b, 0) / moods.length,
    }))
    .sort((a, b) => improvement(b.avgMood - a.avgMood, pm));

  const bestWeather = conditionAvgs.length > 0
    ? { condition: conditionAvgs[0]!.condition, avgMood: Math.round(conditionAvgs[0]!.avgMood * 10) / 10 }
    : null;
  const worstWeather = conditionAvgs.length > 1
    ? { condition: conditionAvgs[conditionAvgs.length - 1]!.condition, avgMood: Math.round(conditionAvgs[conditionAvgs.length - 1]!.avgMood * 10) / 10 }
    : null;

  // Generate summary
  let summary: string | null = null;
  const label = pm?.label.toLowerCase() ?? 'day';
  if (Math.abs(tempCorr) >= 0.3) {
    const warmerIsBetter = improvement(tempCorr, pm) > 0;
    summary = `Your ${label} tends to be better on ${warmerIsBetter ? 'warmer' : 'cooler'} days (correlation: ${Math.round(Math.abs(tempCorr) * 100)}%)`;
  } else if (bestWeather && worstWeather && Math.abs(bestWeather.avgMood - worstWeather.avgMood) > thresholdFor(pm, CLEAR)) {
    summary = `Your ${label} is at its best during "${bestWeather.condition}" weather`;
  }

  return { hasData: true, tempCorrelation: tempCorr, bestWeather, worstWeather, summary };
}

// ── Habit Effects on Next Days ──────────────────────────────────────────────────

export function computeHabitEffects(
  checkboxMetrics: MetricConfig[],
  numericMetrics: MetricConfig[],
  filtered: DailyEntry[],
  pm: MetricConfig | null,
): HabitEffectItem[] {
  const effects: HabitEffectItem[] = [];
  if (!pm || checkboxMetrics.length === 0) return effects;

  const sorted = [...filtered].sort((a, b) => a.date.localeCompare(b.date));
  const entryByDate = new Map(sorted.map(e => [e.date, e]));

  // Value of the metric `offset` calendar days after `date`; null if that day wasn't logged.
  const valueAfter = (date: string, offset: number, metricId: string): number | null => {
    const d = parseLocalDateString(date);
    d.setDate(d.getDate() + offset);
    const v = entryByDate.get(getCurrentDateString(d))?.data[metricId];
    return typeof v === 'number' && !isNaN(v) ? v : null;
  };
  const avgOf = (vals: number[]) =>
    vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10 : null;

  // Baseline: values on all days
  const allMetricVals = sorted
    .map(e => e.data[pm.id])
    .filter((v): v is number => typeof v === 'number' && !isNaN(v));
  if (allMetricVals.length < 5) return effects;
  const baselineAvg = avgOf(allMetricVals)!;

  const metric = numericMetrics.find(m => m.id === pm.id);
  if (!metric) return effects;

  for (const habit of checkboxMetrics) {
    if (metric.id === habit.id) continue;

    const checkedDates = sorted.filter(e => e.data[habit.id] === true).map(e => e.date);
    const uncheckedCount = sorted.length - checkedDates.length;
    if (checkedDates.length < 3 || uncheckedCount < 3) continue;

    // Values on days +1, +2, +3 after a checked habit day
    const after = [1, 2, 3].map(offset =>
      checkedDates.map(d => valueAfter(d, offset, metric.id)).filter((v): v is number => v !== null)
    );
    // Require enough samples per day; sparse days are reported as "no data", not as 0
    const [day1Avg = null, day2Avg = null, day3Avg = null] = after.map(vals => (vals.length >= 2 ? avgOf(vals) : null));
    if (day1Avg === null && day2Avg === null) continue;

    {
      const delta = (avg: number | null) => (avg === null ? 0 : Math.round((avg - baselineAvg) * 10) / 10);
      const day1Delta = delta(day1Avg);
      const day2Delta = delta(day2Avg);
      const day3Delta = delta(day3Avg);

      const deltas = [
        { day: 1 as const, delta: day1Delta },
        { day: 2 as const, delta: day2Delta },
        { day: 3 as const, delta: day3Delta },
      ];
      const strongestDayInfo = deltas.reduce((a, b) => Math.abs(b.delta) > Math.abs(a.delta) ? b : a);

      // Only include if there's a meaningful effect on at least one day
      if (Math.abs(strongestDayInfo.delta) >= thresholdFor(metric, NOTABLE)) {
        effects.push({
          habitId: habit.id,
          habitLabel: habit.label,
          habitIcon: habit.icon ?? '',
          habitColor: habit.color ?? 'var(--primary)',
          metricId: metric.id,
          metricLabel: metric.label,
          metricIcon: metric.icon ?? '',
          metricColor: metric.color ?? 'var(--primary)',
          day1Avg: day1Avg ?? 0,
          day2Avg: day2Avg ?? 0,
          day3Avg: day3Avg ?? 0,
          baselineAvg,
          day1Delta,
          day2Delta,
          day3Delta,
          strongestDay: strongestDayInfo.day,
          strongestEffect: strongestDayInfo.delta,
        });
      }
    }
  }

  // Sort by absolute effect size, limit to top effects
  return effects
    .sort((a, b) => Math.abs(b.strongestEffect) - Math.abs(a.strongestEffect))
    .slice(0, 8);
}

// ── Recommendations ─────────────────────────────────────────────────────────────

export interface RecommendationContext {
  pm: MetricConfig | null;
  entries: DailyEntry[];
  filtered: DailyEntry[];
  metrics: MetricConfig[];
  numericMetrics: MetricConfig[];
  checkboxMetrics: MetricConfig[];
  triggers: TriggerItem[];
  impactMetrics: ImpactMetric[];
  trends: TrendItem[];
  dayOfWeekInfo: DayOfWeekInfo;
  locationInsights: LocationInsightItem[];
  achievements: AchievementItem[];
}

export function computeRecommendations(ctx: RecommendationContext): RecommendationItem[] {
  const {
    pm, entries, filtered, metrics, numericMetrics, checkboxMetrics,
    triggers, impactMetrics, trends, dayOfWeekInfo, locationInsights, achievements,
  } = ctx;
  const list: RecommendationItem[] = [];
  if (!pm) return list;

  const notable = thresholdFor(pm, NOTABLE);
  const higherOrLower = (delta: number) => (delta > 0 ? 'higher' : 'lower');

  const positiveTrigger = triggers.find(t => improvement(t.delta, pm) > notable);
  if (positiveTrigger) {
    list.push({
      key: `trigger-${positiveTrigger.metricId}`,
      icon: positiveTrigger.icon || 'solar:check-circle-bold',
      iconBg: 'rgba(16, 185, 129, 0.12)',
      iconColor: 'var(--success)',
      title: `Keep up "${positiveTrigger.label}"`,
      description: `Your ${pm.label} averages ${fmtNum(Math.abs(positiveTrigger.delta), pm)} ${higherOrLower(positiveTrigger.delta)} when you do it.`,
    });
  }

  const topImpact = impactMetrics.find(m => m.tone > 0 && Math.abs(m.r) > 0.4);
  if (topImpact) {
    list.push({
      key: `impact-${topImpact.metricId}`,
      icon: topImpact.icon || 'solar:graph-up-bold',
      iconBg: 'rgba(30, 64, 175, 0.12)',
      iconColor: 'var(--primary)',
      title: `Focus on "${topImpact.label}"`,
      description: `When it's good, your ${pm.label} tends to be too (${(Math.abs(topImpact.r) * 100).toFixed(0)}% correlation).`,
    });
  }

  const primaryTrend = trends.find(t => t.metricId === pm.id);
  if (primaryTrend?.tone === -1) {
    list.push({
      key: 'declining',
      icon: 'solar:graph-down-bold',
      iconBg: 'rgba(239, 68, 68, 0.12)',
      iconColor: 'var(--error)',
      title: `${pm.label} is declining`,
      description: `Your ${pm.label} has been getting worse. Review what might have changed recently.`,
    });
  } else if (primaryTrend?.tone === 1) {
    list.push({
      key: 'improving',
      icon: 'solar:graph-new-up-bold',
      iconBg: 'rgba(16, 185, 129, 0.12)',
      iconColor: 'var(--success)',
      title: `${pm.label} is improving`,
      description: `It's been getting better — keep doing what you're doing!`,
    });
  }

  if (dayOfWeekInfo.hasData) {
    list.push({
      key: 'best-day',
      icon: 'solar:calendar-bold',
      iconBg: 'rgba(30, 64, 175, 0.12)',
      iconColor: 'var(--primary)',
      title: `${pluralDay(dayOfWeekInfo.bestDay)} are your best days`,
      description: `${pm.label} is at its best on ${pluralDay(dayOfWeekInfo.bestDay)} and its worst on ${pluralDay(dayOfWeekInfo.worstDay)}.`,
    });
  }

  // ── NEW: Negative triggers ──
  const negativeTrigger = triggers.find(t => improvement(t.delta, pm) < -notable);
  if (negativeTrigger) {
    list.push({
      key: `negative-trigger-${negativeTrigger.metricId}`,
      icon: 'solar:danger-bold',
      iconBg: 'rgba(239, 68, 68, 0.12)',
      iconColor: 'var(--error)',
      title: `Reduce "${negativeTrigger.label}" days`,
      description: `Your ${pm.label} averages ${fmtNum(Math.abs(negativeTrigger.delta), pm)} ${higherOrLower(negativeTrigger.delta)} when you check this habit.`,
    });
  }

  // ── NEW: Habit stacking (checkbox correlations) ──
  if (checkboxMetrics.length >= 2) {
    const entryByDate = new Map(filtered.map(e => [e.date, e]));

    for (const cbA of checkboxMetrics) {
      for (const cbB of checkboxMetrics) {
        if (cbA.id === cbB.id) continue;
        if (list.find(r => r.key === `habit-stack-${cbA.id}-${cbB.id}`)) continue;

        // Every logged day counts, including days when neither habit was done —
        // dropping those would bias the correlation downward.
        const pairs = Array.from(entryByDate.values(), entry => ({
          valA: entry.data[cbA.id] === true ? 1 : 0,
          valB: entry.data[cbB.id] === true ? 1 : 0,
        }));

        if (pairs.length < 10) continue;

        const aVals = pairs.map(p => p.valA);
        const bVals = pairs.map(p => p.valB);
        const aCount = aVals.filter(v => v === 1).length;
        const bCount = bVals.filter(v => v === 1).length;
        if (aCount < 3 || bCount < 3) continue;
        const r = pearson(aVals, bVals);

        if (r > 0.35 && list.length < 20) {
          const both = pairs.filter(p => p.valA === 1 && p.valB === 1).length;
          const pct = Math.round((both / Math.min(aCount, bCount)) * 100);

          list.push({
            key: `habit-stack-${cbA.id}-${cbB.id}`,
            icon: 'solar:link-bold',
            iconBg: 'rgba(30, 64, 175, 0.12)',
            iconColor: 'var(--primary)',
            title: `Stack: "${cbA.label}" → "${cbB.label}"`,
            description: `These habits often go together (${pct}% overlap). Try pairing them intentionally.`,
          });
          break;
        }
      }
      if (list.some(r => r.key.startsWith('habit-stack'))) break;
    }
  }

  // ── NEW: Abandoned habits (low recent fill rate) ──
  for (const cb of checkboxMetrics) {
    if (list.length >= 20) break;
    const recentFilled = filtered.filter(e => e.data[cb.id] != null).length;
    const recentFillRate = filtered.length ? recentFilled / filtered.length : 0;

    const allFilled = entries.filter(e => e.data[cb.id] != null).length;
    const allFillRate = entries.length ? allFilled / entries.length : 0;

    if (recentFillRate < 0.3 && allFillRate > 0.6 && filtered.length >= 14) {
      list.push({
        key: `abandoned-${cb.id}`,
        icon: 'solar:refresh-bold',
        iconBg: 'rgba(245, 158, 11, 0.12)',
        iconColor: 'var(--warning)',
        title: `Revive "${cb.label}"`,
        description: `You used to track this ${Math.round(allFillRate * 100)}% of days, now only ${Math.round(recentFillRate * 100)}% recently.`,
      });
      break;
    }
  }

  // ── NEW: Declining non-primary metrics ──
  const decliningMetric = trends.find(t => t.metricId !== pm.id && t.tone === -1);
  if (decliningMetric && list.length < 20) {
    const metric = metrics.find(m => m.id === decliningMetric.metricId);
    if (metric) {
      list.push({
        key: `declining-${decliningMetric.metricId}`,
        icon: 'solar:graph-down-bold',
        iconBg: 'rgba(239, 68, 68, 0.12)',
        iconColor: 'var(--error)',
        title: `Address declining ${decliningMetric.label}`,
        description: `This metric has been getting worse. Consider reviewing what might have changed.`,
      });
    }
  }

  // ── NEW: Low fill rate metrics ──
  for (const metric of metrics) {
    if (list.length >= 20) break;
    if (metric.id === pm.id) continue;

    const filled = filtered.filter(e => e.data[metric.id] != null).length;
    const fillRate = filtered.length ? filled / filtered.length : 0;

    if (fillRate < 0.3 && fillRate > 0 && filtered.length >= 14) {
      list.push({
        key: `low-fill-${metric.id}`,
        icon: 'solar:question-circle-bold',
        iconBg: 'rgba(245, 158, 11, 0.12)',
        iconColor: 'var(--warning)',
        title: `Track "${metric.label}" more often`,
        description: `Only logged ${filled}/${filtered.length} days. More data helps identify patterns.`,
      });
      break;
    }
  }

  // ── NEW: Location insights (best locations) ──
  for (const locInsight of locationInsights) {
    if (list.length >= 20) break;
    if (locInsight.places.length < 2) continue;

    const best = locInsight.places[0]!;
    const other = locInsight.places[1]!;

    if (best.avgMood != null && other.avgMood != null && improvement(best.avgMood - other.avgMood, pm) > thresholdFor(pm, LARGE)) {
      list.push({
        key: `location-${locInsight.metricId}`,
        icon: 'solar:map-point-bold',
        iconBg: 'rgba(16, 185, 129, 0.12)',
        iconColor: 'var(--success)',
        title: `Your ${pm.label} peaks at "${best.name}"`,
        description: `Avg ${fmtNum(best.avgMood, pm)} there vs ${fmtNum(other.avgMood, pm)} at "${other.name}". Consider spending more time in that location.`,
      });
      break;
    }
  }

  // ── NEW: Milestone celebrations ──
  const totalEntries = entries.length;
  const milestones = [50, 100, 250, 500, 1000];
  for (const milestone of milestones) {
    if (totalEntries >= milestone - 10 && totalEntries < milestone) {
      const remaining = milestone - totalEntries;
      list.push({
        key: `milestone-${milestone}`,
        icon: 'solar:cup-star-bold',
        iconBg: 'rgba(212, 175, 55, 0.12)',
        iconColor: 'var(--gold)',
        title: `Almost at ${milestone} entries!`,
        description: `You have ${totalEntries} entries. Just ${remaining} more to hit this milestone!`,
      });
      break;
    }
  }

  // ── NEW: Personal best challenge ──
  const pbAchievement = achievements.find(a => a.key === 'record-high');
  if (pbAchievement && list.length < 20) {
    list.push({
      key: 'challenge-personal-best',
      icon: 'solar:target-bold',
      iconBg: 'rgba(30, 64, 175, 0.12)',
      iconColor: 'var(--primary)',
      title: `Challenge: Beat your ${pm.label} record`,
      description: pbAchievement.description + ' Can you top it?',
    });
  }

  // ── NEW: Best vs worst day action ──
  const dayGap = dayOfWeekInfo.bestVal - dayOfWeekInfo.worstVal;
  if (dayOfWeekInfo.hasData && Math.abs(dayGap) > thresholdFor(pm, SIGNIFICANT)) {
    const diff = Math.abs(dayGap).toFixed(1);
    list.push({
      key: 'day-pattern-action',
      icon: 'solar:calendar-minimalistic-bold',
      iconBg: 'rgba(30, 64, 175, 0.12)',
      iconColor: 'var(--primary)',
      title: `Replicate ${dayOfWeekInfo.bestDay} patterns`,
      description: `${pm.label} is ${diff} points ${higherOrLower(dayGap)} on ${pluralDay(dayOfWeekInfo.bestDay)} vs ${pluralDay(dayOfWeekInfo.worstDay)}. What do you do differently?`,
    });
  }

  // ── NEW: Improve low-performing metrics ──
  // Only sliders have a known scale; number/calculated metrics (e.g. hours, steps) can't be judged "low".
  const lowMetric = numericMetrics.find(m => {
    if (m.id === pm.id || m.type !== 'slider') return false;
    const vals = getNumericVals(m.id, filtered);
    if (vals.length < 5) return false;
    const avg = vals.reduce((s, p) => s + p.v, 0) / vals.length;
    return goodness(avg, m) < 0.5; // On the worse half of the scale, whichever way it runs
  });
  if (lowMetric && list.length < 20) {
    const vals = getNumericVals(lowMetric.id, filtered);
    const avg = vals.reduce((s, p) => s + p.v, 0) / vals.length;
    list.push({
      key: `low-performing-${lowMetric.id}`,
      icon: lowMetric.icon || 'solar:arrow-up-bold',
      iconBg: 'rgba(245, 158, 11, 0.12)',
      iconColor: 'var(--warning)',
      title: `Boost your ${lowMetric.label}`,
      description: `Currently averaging ${fmtNum(avg, lowMetric)}. Small improvements here could compound over time.`,
    });
  }

  return list;
}
