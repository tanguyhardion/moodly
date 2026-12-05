// ============================================
// Moodly - Clock-time helpers
//
// This file is duplicated byte-for-byte in:
//   moodly-frontend/app/shared/time.ts
//   moodly-backend/shared/time.ts
// Edit one, copy it to the other, and run `npm run check:types` in moodly-backend.
// Keep it dependency-free: pure functions over the shared types only.
//
// Clock times wrap around midnight, so they are averaged as angles on a 24-hour dial:
// 23:00 and 02:00 average to 00:30, not to the middle of the day.
// ============================================

import type { TimeReminder } from '../types/shared';

const DAY_MINUTES = 1440;

/** Fewer readings than this and there is no usual time yet. */
export const USUAL_TIME_MIN_SAMPLES = 5;

/** Only the most recent readings count, so the usual time follows changing habits. */
const USUAL_TIME_WINDOW = 30;

/** A reading this many days older than the latest one weighs half as much. */
const USUAL_TIME_HALF_LIFE_DAYS = 14;

/** Readings further than this from the first estimate are one-off nights and are left out. */
const USUAL_TIME_OUTLIER_MINUTES = 180;

/** "HH:MM" to minutes since midnight; null for anything else. */
export function parseClockTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Minutes since midnight to "HH:MM". */
export function formatClockTime(minutes: number): string {
  const m = ((Math.round(minutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Shortest distance between two clock times, across midnight: 0 to 720 minutes. */
export function clockDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % DAY_MINUTES;
  return Math.min(d, DAY_MINUTES - d);
}

/** Weighted mean of clock times on a 24-hour dial. Null when there are none, or they cancel out. */
export function circularMean(points: { minutes: number; weight?: number }[]): number | null {
  let sin = 0;
  let cos = 0;
  for (const p of points) {
    const angle = (p.minutes / DAY_MINUTES) * 2 * Math.PI;
    const w = p.weight ?? 1;
    sin += w * Math.sin(angle);
    cos += w * Math.cos(angle);
  }
  if (Math.hypot(sin, cos) < 1e-9) return null;
  return ((Math.atan2(sin, cos) / (2 * Math.PI)) * DAY_MINUTES + DAY_MINUTES) % DAY_MINUTES;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export interface UsualTime {
  /** Minutes since midnight, or null while there are not enough readings. */
  minutes: number | null;
  /** Readings it is based on. */
  samples: number;
  /** Readings needed before there is a usual time. */
  needed: number;
}

/**
 * The time a metric is usually logged at, from past entries' values: a circular mean of
 * the latest readings, recent ones weighing more, after leaving out one-off outliers.
 */
export function usualTime(readings: { date: string; value: unknown }[]): UsualTime {
  const recent = readings
    .flatMap(r => {
      const minutes = parseClockTime(r.value);
      return minutes === null ? [] : [{ date: r.date, minutes }];
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, USUAL_TIME_WINDOW);

  const needed = USUAL_TIME_MIN_SAMPLES;
  if (recent.length < needed) return { minutes: null, samples: recent.length, needed };

  const latest = recent[0]!.date;
  const weighted = recent.map(r => ({
    minutes: r.minutes,
    weight: 0.5 ** (daysBetween(r.date, latest) / USUAL_TIME_HALF_LIFE_DAYS),
  }));

  const first = circularMean(weighted);
  if (first === null) return { minutes: null, samples: recent.length, needed };

  const kept = weighted.filter(p => clockDistance(p.minutes, first) <= USUAL_TIME_OUTLIER_MINUTES);
  // Too scattered to call anything an outlier: keep every reading
  const used = kept.length >= needed ? kept : weighted;
  const minutes = circularMean(used) ?? first;
  return { minutes: Math.round(minutes) % DAY_MINUTES, samples: used.length, needed };
}

/** The YYYY-MM-DD after `date`. */
function nextDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/**
 * The entry a reminder fills when it goes off at `hour` on `today`: tomorrow's for a time
 * logged the evening before (after noon), today's otherwise.
 */
export function reminderEntryDate(today: string, hour: number, reminder: TimeReminder): string {
  return reminder.nextDay && hour >= 12 ? nextDate(today) : today;
}
