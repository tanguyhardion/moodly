// ============================================
// Moodly - Scale & direction helpers
//
// This file is duplicated byte-for-byte in:
//   moodly-frontend/app/shared/scale.ts
//   moodly-backend/shared/scale.ts
// Edit one, copy it to the other, and run `npm run check:types` in moodly-backend.
// Keep it dependency-free: pure functions over the shared types only.
//
// Nothing here knows any metric by name: every rule comes from a metric's own
// configuration (range, step, input, direction) or from the user's main metric.
// ============================================

import type { MetricConfig, ScaleInput, SliderMetricConfig } from '../types/shared';

/** Scales with at most this many values are suggested as buttons; longer ones as a slider. */
export const MAX_SUGGESTED_BUTTONS = 7;

/** A scale never offers more values than this, however small its step. */
export const MAX_SCALE_STEPS = 11;

/** Metrics whose value is a number. */
export type NumericMetricConfig = Extract<MetricConfig, { type: 'slider' | 'number' | 'calculated' }>;

export function isScaleMetric(metric: MetricConfig | null | undefined): metric is SliderMetricConfig {
  return metric?.type === 'slider';
}

export function isNumericMetric(metric: MetricConfig | null | undefined): metric is NumericMetricConfig {
  return metric?.type === 'slider' || metric?.type === 'number' || metric?.type === 'calculated';
}

/**
 * The scale metric the app revolves around: the one the user chose, or else the first
 * scale metric in their order. Null when there is no scale metric at all.
 */
export function findMainMetric(
  metrics: MetricConfig[],
  mainMetricId?: string | null,
): SliderMetricConfig | null {
  const scales = metrics.filter(isScaleMetric).sort((a, b) => a.order - b.order);
  return scales.find((m) => m.id === mainMetricId) ?? scales[0] ?? null;
}

/** Every selectable value of a scale, low to high, capped at MAX_SCALE_STEPS. */
export function scaleSteps(metric: Pick<SliderMetricConfig, 'min' | 'max' | 'step'>): number[] {
  const step = metric.step > 0 ? metric.step : 1;
  const values: number[] = [];
  for (let v = metric.min; v <= metric.max + 1e-9 && values.length < MAX_SCALE_STEPS; v += step) {
    values.push(Math.round(v * 1000) / 1000);
  }
  return values;
}

/** The input suggested for a scale of this size. */
export function suggestScaleInput(metric: Pick<SliderMetricConfig, 'min' | 'max' | 'step'>): ScaleInput {
  return scaleSteps(metric).length <= MAX_SUGGESTED_BUTTONS ? 'buttons' : 'slider';
}

/** The input a scale is shown with: the user's choice, else the suggestion. */
export function scaleInput(metric: SliderMetricConfig): ScaleInput {
  return metric.input ?? suggestScaleInput(metric);
}

/** Width of a metric's range, or null when it has no bounded range. */
export function metricRange(metric: MetricConfig | null | undefined): number | null {
  if (!metric || (metric.type !== 'slider' && metric.type !== 'number')) return null;
  const { min, max } = metric;
  return min != null && max != null && max > min ? max - min : null;
}

/** +1 when higher values are better for this metric, -1 when lower values are. */
export function direction(metric: MetricConfig | null | undefined): 1 | -1 {
  return isNumericMetric(metric) && metric.lowerIsBetter ? -1 : 1;
}

/** A raw change turned into "how much better": positive is an improvement whatever the direction. */
export function improvement(delta: number, metric: MetricConfig | null | undefined): number {
  return delta * direction(metric);
}

/**
 * How good a value is on its scale, from 0 (worst end) to 1 (best end).
 * Respects the metric's direction; 0.5 when the range is empty.
 */
export function goodness(value: number, metric: { min?: number; max?: number; lowerIsBetter?: boolean }): number {
  const min = metric.min ?? 0;
  const max = metric.max ?? 1;
  const t = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0.5;
  return metric.lowerIsBetter ? 1 - t : t;
}

/**
 * A threshold given as a share of the metric's range (e.g. 0.1 = a tenth of the scale),
 * so the same rule works on a 1–5 scale and a 1–10 one. Metrics without a bounded range
 * fall back to `fallback`, in the metric's own units.
 */
export function rangeShare(metric: MetricConfig | null | undefined, share: number, fallback: number): number {
  const range = metricRange(metric);
  return range != null ? range * share : fallback;
}
