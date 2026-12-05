<template>
  <div ref="root" class="flex flex-col gap-2 scroll-mb-4">
    <!-- A short period: a calendar of its weeks -->
    <div v-if="isRange" class="cal" role="grid" :aria-label="caption">
      <span />
      <span v-for="(d, i) in WEEKDAY_HEADS" :key="`h${i}`" class="head">{{ d }}</span>
      <template v-for="week in rangeWeeks" :key="week.days[0]!.date">
        <span class="month">{{ week.month }}</span>
        <button
          v-for="cell in week.days"
          :key="cell.date"
          type="button"
          class="cell"
          :class="{ 'is-on': cell.on, 'is-out': cell.out }"
          :style="cell.style"
          :disabled="cell.out || !cell.logged"
          :title="cell.title"
          :aria-label="cell.title"
          @click="openDay(cell.date)"
        >
          {{ cell.day }}
        </button>
      </template>
    </div>

    <!-- Spread across the year: one row per month -->
    <div v-else class="pixels" role="grid" :aria-label="caption">
      <template v-for="(row, m) in yearRows" :key="m">
        <span class="month-label">{{ MONTH_INITIALS[m] }}</span>
        <button
          v-for="cell in row"
          :key="cell.key"
          type="button"
          class="pixel"
          :class="{ 'is-on': cell.on, 'is-empty': !cell.date }"
          :style="cell.style"
          :disabled="!cell.date || !cell.logged"
          :title="cell.title"
          :aria-label="cell.title"
          @click="cell.date && openDay(cell.date)"
        />
      </template>
    </div>

    <p class="text-center text-[12px] text-muted">{{ caption }} · tap a day to open it</p>
  </div>
</template>

<script setup lang="ts">
import { MOOD_COLORS, moodLevel } from '~/utils/moodColors';
import { getCurrentDateString, parseLocalDateString } from '~/utils/helpers';

const props = defineProps<{
  /** The days this stat is about; they are lit up, every other day is dimmed */
  dates: string[];
  year: number;
  /** Force the whole-year view even for a short run of days */
  wholeYear?: boolean;
}>();

const WEEKDAY_HEADS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const MONTH_INITIALS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
/** Longest span still drawn as a calendar; anything wider uses the year grid. */
const MAX_RANGE_DAYS = 70;

const { entries } = useMoodly();
const { moodMetric } = useMoodTheme();

const entriesByDate = computed(() => new Map(entries.value.map(e => [e.date, e])));
const highlighted = computed(() => new Set(props.dates));
const sorted = computed(() => [...props.dates].sort());

const fmt = (date: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  parseLocalDateString(date).toLocaleDateString('en-US', opts);

const span = computed(() => {
  const first = sorted.value[0];
  const last = sorted.value[sorted.value.length - 1];
  if (!first || !last) return 0;
  return Math.round((parseLocalDateString(last).getTime() - parseLocalDateString(first).getTime()) / 86_400_000) + 1;
});
const isRange = computed(() => !props.wholeYear && span.value > 0 && span.value <= MAX_RANGE_DAYS);

const caption = computed(() => {
  const first = sorted.value[0];
  const last = sorted.value[sorted.value.length - 1];
  if (!first || !last) return 'No days';
  if (first === last) return fmt(first, { weekday: 'long', month: 'long', day: 'numeric' });
  const n = props.dates.length;
  return isRange.value && n === span.value ? `${fmt(first)} – ${fmt(last)}` : `${n} days in ${props.year}`;
});

function cellInfo(date: string) {
  const entry = entriesByDate.value.get(date);
  const metric = moodMetric.value;
  const value = metric && entry ? entry.data[metric.id] : null;
  const on = highlighted.value.has(date);
  const label = fmt(date, { weekday: 'short', month: 'short', day: 'numeric' });
  let background: string | undefined;
  let color: string | undefined;
  if (on && metric && typeof value === 'number') {
    background = MOOD_COLORS[moodLevel(value, metric)].color;
    color = MOOD_COLORS[moodLevel(value, metric)].ink;
  } else if (on && entry) {
    background = 'var(--mood-strong)';
    color = 'var(--surface)';
  }
  return {
    on,
    logged: !!entry,
    style: background ? { background, color } : undefined,
    title: typeof value === 'number' ? `${label}: ${metric!.label} ${value}` : entry ? `${label}: logged` : label,
  };
}

const rangeWeeks = computed(() => {
  const first = sorted.value[0];
  const last = sorted.value[sorted.value.length - 1];
  if (!isRange.value || !first || !last) return [];
  // Pad to whole weeks, Monday first
  const start = parseLocalDateString(first);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const end = parseLocalDateString(last);
  end.setDate(end.getDate() + ((7 - end.getDay()) % 7));

  const weeks = [];
  let lastMonth = -1;
  for (const d = new Date(start); d <= end; ) {
    const days = [];
    // The month name shows on the first row and wherever a new month starts
    const firstOfMonth = Array.from({ length: 7 }, (_, i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + i))
      .find(x => x.getDate() === 1 && getCurrentDateString(x) >= first && getCurrentDateString(x) <= last);
    const labelDate = firstOfMonth ?? (lastMonth === -1 ? new Date(d) : null);
    for (let i = 0; i < 7; i++, d.setDate(d.getDate() + 1)) {
      const date = getCurrentDateString(d);
      days.push({ date, day: d.getDate(), out: date < first || date > last, ...cellInfo(date) });
    }
    if (labelDate) lastMonth = labelDate.getMonth();
    weeks.push({ month: labelDate ? labelDate.toLocaleDateString('en-US', { month: 'short' }) : '', days });
  }
  return weeks;
});

const yearRows = computed(() =>
  MONTH_INITIALS.map((_, m) => {
    const daysInMonth = new Date(props.year, m + 1, 0).getDate();
    return Array.from({ length: 31 }, (_, i) => {
      if (i >= daysInMonth) return { key: `${m}-${i}`, date: null, on: false, logged: false, style: undefined, title: '' };
      const date = `${props.year}-${String(m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
      return { key: date, date, ...cellInfo(date) };
    });
  }),
);

// Opened below a list, it can land off screen: bring it into view
const root = ref<HTMLElement | null>(null);
onMounted(() => root.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));

function openDay(date: string) {
  navigateTo({ path: '/', query: { date } });
}
</script>

<style scoped>
.cal {
  display: grid;
  grid-template-columns: 2.2rem repeat(7, minmax(0, 2.4rem));
  justify-content: center;
  gap: 4px;
}

.head,
.month {
  font-size: 11px;
  color: var(--color-muted);
  text-align: center;
  align-self: center;
}

.month {
  text-align: left;
  font-weight: 700;
}

.cell {
  aspect-ratio: 1;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  background: var(--color-surface-2);
  color: var(--color-muted);
  transition: transform 0.1s;
}

.cell.is-on {
  font-weight: 800;
}

.cell.is-out {
  background: transparent;
  color: var(--color-faint);
  opacity: 0.5;
}

.cell:not(:disabled):hover,
.pixel:not(:disabled):hover {
  transform: scale(1.15);
}

.pixels {
  display: grid;
  grid-template-columns: 0.9rem repeat(31, minmax(0, 1fr));
  gap: 2px;
}

.month-label {
  font-size: 9px;
  line-height: 1;
  color: var(--color-muted);
  text-align: center;
  align-self: center;
}

.pixel {
  aspect-ratio: 1;
  border-radius: 2px;
  background: var(--color-surface-2);
}

.pixel.is-empty {
  background: transparent;
}

.pixel:not(.is-on):not(.is-empty) {
  opacity: 0.55;
}

.pixel.is-on:hover {
  transform: scale(1.5);
}
</style>
