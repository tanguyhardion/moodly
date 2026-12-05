<template>
  <div class="flex flex-col gap-3">
    <MetricHeader :config="config">
      <span class="font-display text-xl font-bold tabular-nums">
        {{ currentValue ?? '–' }}<span class="text-sm font-medium text-faint">/{{ config.max }}</span>
      </span>
    </MetricHeader>

    <!-- One tap target per value -->
    <div
      v-if="scaleInput(config) === 'buttons'"
      class="grid gap-2"
      :style="{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }"
      role="radiogroup"
      :aria-label="config.label"
    >
      <button
        v-for="v in steps"
        :key="v"
        type="button"
        role="radio"
        :aria-checked="v === currentValue"
        :aria-label="`${config.label} ${v}`"
        class="h-11 rounded-full text-sm font-bold tabular-nums transition"
        :class="v === currentValue ? 'scale-105' : 'hover:brightness-95 dark:hover:brightness-125'"
        :style="stepStyle(v)"
        @click="emit('update:modelValue', v)"
      >
        {{ v }}
      </button>
    </div>

    <!-- A draggable range: the native input takes the input, the drawn thumb glides to it -->
    <div
      v-else
      class="range"
      :class="{ 'is-empty': currentValue === null }"
      :style="{ '--range-p': progress, '--range-accent': rangeAccent }"
    >
      <div class="range-track" aria-hidden="true">
        <div class="range-fill" />
        <div class="range-thumb" />
      </div>
      <input
        type="range"
        :min="config.min"
        :max="config.max"
        :step="config.step"
        :value="currentValue ?? config.min"
        :aria-label="config.label"
        class="range-input"
        @input="handleInput"
        @pointerup="commitIfEmpty"
      />
    </div>

    <div class="flex justify-between text-xs font-medium text-muted">
      <span>{{ config.labels?.[0] || config.min }}</span>
      <span>{{ config.labels?.[1] || config.max }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { SliderMetricConfig, MetricValue } from '~/types';
import { MOOD_COLORS, moodLevel } from '~/utils/moodColors';
import { scaleInput, scaleSteps } from '~/shared/scale';

const props = defineProps<{
  config: SliderMetricConfig;
  modelValue: MetricValue;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: number];
}>();

const { mainMetric } = useMoodTheme();

const currentValue = computed(() => {
  const v = props.modelValue;
  return typeof v === 'number' ? v : null;
});

const steps = computed(() => scaleSteps(props.config));

/** How far along the scale the value sits, 0..1. */
const progress = computed(() => {
  const range = props.config.max - props.config.min;
  if (range === 0 || currentValue.value === null) return 0;
  return (currentValue.value - props.config.min) / range;
});

const isMainMetric = computed(() => mainMetric.value?.id === props.config.id);
const accent = computed(() => props.config.color || 'var(--mood)');

/** The main metric's slider follows its level color, like its buttons do. */
const rangeAccent = computed(() =>
  isMainMetric.value && currentValue.value !== null
    ? MOOD_COLORS[moodLevel(currentValue.value, props.config)].color
    : accent.value,
);

/** Main metric: each value wears its level color. Others: the metric's accent when selected. */
function stepStyle(v: number) {
  const selected = v === currentValue.value;
  if (isMainMetric.value) {
    const { color, ink } = MOOD_COLORS[moodLevel(v, props.config)];
    // Unselected values stay faintly tinted; the selected one is solid with an offset ring so it reads at a glance
    return selected
      ? { background: color, color: ink, boxShadow: `0 0 0 2px var(--surface), 0 0 0 4px ${color}` }
      : { background: `color-mix(in srgb, ${color} 12%, var(--surface))`, color: `color-mix(in srgb, ${color} 55%, var(--muted))` };
  }
  return selected
    ? { background: accent.value, color: props.config.color ? readableInk(props.config.color) : 'var(--mood-ink)' }
    : { background: 'var(--surface-2)', color: 'var(--muted)' };
}

function handleInput(e: Event) {
  const val = Number((e.target as HTMLInputElement).value);
  emit('update:modelValue', val);
}

/** An empty slider rests on its minimum, so a tap there fires no input event: record it here. */
function commitIfEmpty(e: PointerEvent) {
  if (currentValue.value === null) handleInput(e);
}
</script>
