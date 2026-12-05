import { goodness } from '~/shared/scale';

export type MoodLevel = 1 | 2 | 3 | 4 | 5;

/** Background color and readable text color for each level, worst to best. */
export const MOOD_COLORS: Record<MoodLevel, { color: string; ink: string }> = {
  1: { color: '#5b6cd6', ink: '#ffffff' },
  2: { color: '#3fa7c9', ink: '#0f2330' },
  3: { color: '#8cbf4a', ink: '#1b2410' },
  4: { color: '#f2a93b', ink: '#2a1a05' },
  5: { color: '#f2677a', ink: '#2b0c12' },
};

/** Maps a value on the metric's own range onto the five color levels, 5 being its best end. */
export function moodLevel(value: number, metric: { min?: number; max?: number; lowerIsBetter?: boolean }): MoodLevel {
  return (1 + Math.round(goodness(value, metric) * 4)) as MoodLevel;
}
