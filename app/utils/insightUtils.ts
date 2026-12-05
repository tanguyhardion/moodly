import type { MetricConfig, NumberMetricConfig, SliderMetricConfig } from '~/types';
import { improvement } from '~/shared/scale';

export function fmtNum(v: number, metric: MetricConfig | null): string {
  if (!metric) return String(Math.round(v * 10) / 10);
  const unit = (metric as NumberMetricConfig).unit;
  const max = (metric as SliderMetricConfig).max;
  if (metric.type === 'slider' && max != null) return `${Math.round(v * 10) / 10}/${max}`;
  if (unit) return `${Math.round(v * 10) / 10} ${unit}`;
  return String(Math.round(v * 10) / 10);
}

export function hexToRgba(color: string, alpha: number): string {
  if (!color) return `color-mix(in srgb, var(--mood) ${alpha * 100}%, transparent)`;
  if (!color.startsWith('#')) return `color-mix(in srgb, ${color} ${alpha * 100}%, transparent)`;
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Text color for a signed change: green when it's an improvement, red when it's worse,
 * muted when flat. Pass the metric so "lower is better" metrics read the right way round;
 * without one, `delta` is taken as already direction-adjusted (a `tone`).
 */
export function toneClass(delta: number, metric?: MetricConfig | null): string {
  const effect = improvement(delta, metric);
  return effect > 0 ? 'text-success' : effect < 0 ? 'text-danger' : 'text-muted';
}

/** -1, 0 or 1: whether a change is worse, flat or better for this metric. */
export function toneOf(delta: number, metric?: MetricConfig | null): -1 | 0 | 1 {
  return Math.sign(improvement(delta, metric)) as -1 | 0 | 1;
}

/** Arrow icon for a signed change. */
export function toneIcon(delta: number): string {
  return delta > 0 ? 'solar:arrow-up-bold' : delta < 0 ? 'solar:arrow-down-bold' : 'solar:minus-circle-bold';
}
