<template>
  <div v-if="isLoading || isConfigLoading" class="page">
    <LoadingState message="Wrapping up your year…" />
  </div>

  <div v-else-if="stats.daysLogged === 0" class="page">
    <div class="empty-state">
      <Icon name="solar:gift-bold" size="44" class="text-faint" />
      <p class="text-lg font-bold text-ink">Nothing to wrap for {{ year }}</p>
      <p class="max-w-xs text-sm">Check in during {{ year }} and your recap will show up here.</p>
      <div class="mt-2 flex gap-2">
        <button v-if="hasYear(year - 1)" class="btn btn-secondary btn-sm" type="button" @click="setYear(year - 1)">See {{ year - 1 }}</button>
        <NuxtLink to="/insights" class="btn btn-ghost btn-sm">Back to insights</NuxtLink>
      </div>
    </div>
  </div>

  <div v-else class="story" @touchstart.passive="onTouchStart" @touchend="onTouchEnd">
    <!-- Contents: always visible on wide screens -->
    <aside class="hidden w-64 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-surface/60 p-4 lg:flex">
      <div class="mb-3 flex items-center gap-1">
        <button class="icon-btn size-8" type="button" title="Previous year" :disabled="!hasYear(year - 1)" @click="setYear(year - 1)">
          <Icon name="solar:alt-arrow-left-bold" size="16" />
        </button>
        <p class="flex-1 text-center font-display text-lg font-extrabold">Wrapped {{ year }}</p>
        <button class="icon-btn size-8" type="button" title="Next year" :disabled="!hasYear(year + 1)" @click="setYear(year + 1)">
          <Icon name="solar:alt-arrow-right-bold" size="16" />
        </button>
      </div>
      <ChapterList :chapters="chapters" :index="index" @go="go" />
    </aside>

    <div class="relative flex min-w-0 flex-1 flex-col" :class="{ 'hero-mode': isHero }">
      <!-- Progress: one segment per chapter, each one jumps there -->
      <header class="flex items-center gap-2 px-3 pt-3 pb-1">
        <button class="icon-btn size-9 lg:hidden" type="button" title="Contents" aria-haspopup="dialog" @click="showContents = true">
          <Icon name="solar:clipboard-list-bold" size="20" />
        </button>
        <div class="flex flex-1 gap-1" role="tablist" aria-label="Chapters">
          <button
            v-for="(c, i) in chapters"
            :key="c.id"
            type="button"
            role="tab"
            class="segment"
            :class="{ 'is-done': i < index, 'is-current': i === index }"
            :aria-selected="i === index"
            :aria-label="c.title"
            :title="c.title"
            @click="go(i)"
          />
        </div>
        <button class="icon-btn size-9" type="button" title="Close" @click="close">
          <Icon name="solar:close-circle-bold" size="22" />
        </button>
      </header>

      <main ref="scroller" class="flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
        <Transition :name="direction === 1 ? 'next' : 'prev'" mode="out-in">
          <section :key="`${year}-${chapter.id}`" class="slide" >
            <!-- Intro -->
            <template v-if="chapter.id === 'intro'">
              <p class="eyebrow !text-current opacity-80">Moodly Wrapped</p>
              <h1 class="font-display text-8xl font-extrabold tabular-nums sm:text-9xl">{{ year }}</h1>
              <p class="max-w-xs text-lg opacity-90">{{ isFinished ? 'Your year in check-ins.' : 'Your year so far.' }}</p>
              <button class="btn mt-6 bg-white/90 text-[#2b0c12] hover:bg-white" type="button" @click="go(index + 1)">
                Start
                <Icon name="solar:alt-arrow-right-bold" size="18" />
              </button>
              <p class="mt-2 text-[13px] opacity-75">{{ chapters.length - 2 }} chapters · jump to any of them from the {{ wide ? 'list on the left' : 'bar or the list button above' }}</p>
            </template>

            <!-- Showing up -->
            <template v-else-if="chapter.id === 'days'">
              <p class="eyebrow">You checked in</p>
              <p class="big"><CountUp :value="stats.daysLogged" /></p>
              <p class="lead">days, {{ pct(stats.daysLogged / stats.daysInYear) }}% of {{ isFinished ? 'the year' : 'the year so far' }}.</p>
              <p v-if="stats.firstDate" class="text-muted">
                It started on <DayLink :date="stats.firstDate" />.
              </p>
              <WrappedWhen id="logged" :dates="stats.loggedDates" :year="year" label="See every day" whole-year />

              <template v-if="stats.longestStreak && stats.longestStreak.dates.length > 1">
                <hr class="divider" />
                <p class="eyebrow">Longest streak</p>
                <p class="big"><CountUp :value="stats.longestStreak.dates.length" /></p>
                <p class="lead">days in a row, {{ rangeText(stats.longestStreak) }}.</p>
                <WrappedWhen id="streak" :dates="stats.longestStreak.dates" :year="year" />
              </template>
            </template>

            <!-- Mood -->
            <template v-else-if="chapter.id === 'mood' && mainMetric && stats.avgMood !== null">
              <p class="eyebrow">Average {{ moodLabel }}</p>
              <p class="big" :style="{ color: levelColor(stats.avgMood) }">
                <CountUp :value="stats.avgMood" :decimals="1" /><span class="text-2xl text-muted">/{{ mainMetric.max }}</span>
              </p>
              <div class="w-full max-w-md">
                <div class="flex h-5 overflow-hidden rounded-full" aria-hidden="true">
                  <button
                    v-for="level in LEVELS"
                    :key="level"
                    type="button"
                    class="h-full transition-opacity"
                    :class="{ 'opacity-40': focus?.startsWith('level-') && focus !== `level-${level}` }"
                    :style="{ width: `${stats.moodShare[level] * 100}%`, background: MOOD_COLORS[level].color }"
                    :title="`${LEVEL_NAMES[level]}: ${stats.moodDates[level].length} days`"
                    @click="toggleFocus(`level-${level}`)"
                  />
                </div>
                <p class="mt-3 text-muted">
                  <strong class="text-ink">{{ pct(stats.moodShare[4] + stats.moodShare[5]) }}%</strong> good days,
                  <strong class="text-ink">{{ pct(stats.moodShare[1] + stats.moodShare[2]) }}%</strong> tough ones.
                </p>
              </div>
              <div class="flex flex-wrap justify-center gap-2">
                <button
                  v-for="level in LEVELS.filter(l => stats.moodDates[l].length)"
                  :key="level"
                  type="button"
                  class="chip"
                  :class="{ 'chip-on': focus === `level-${level}` }"
                  @click="toggleFocus(`level-${level}`)"
                >
                  <span class="size-3 rounded-full" :style="{ background: MOOD_COLORS[level].color }" />
                  {{ LEVEL_NAMES[level] }} · {{ stats.moodDates[level].length }}
                </button>
              </div>
              <WrappedDays v-if="focusedLevel" :key="focus!" :dates="stats.moodDates[focusedLevel]" :year="year" whole-year class="w-full" />
              <p v-else class="text-[13px] text-muted">Pick a color to see which days they were.</p>
            </template>

            <!-- Month by month -->
            <template v-else-if="chapter.id === 'months' && mainMetric">
              <p class="eyebrow">Month by month</p>
              <div class="flex h-44 w-full max-w-md items-end gap-1.5">
                <button
                  v-for="m in stats.months"
                  :key="m.key"
                  type="button"
                  class="group flex h-full flex-1 flex-col items-center justify-end gap-1"
                  :disabled="m.avg === null"
                  :title="m.avg === null ? `${MONTHS[m.key]}: no ${moodLabel}` : `${MONTHS[m.key]}: ${m.avg.toFixed(1)} over ${m.dates.length} days`"
                  @click="toggleFocus(`month-${m.key}`)"
                >
                  <span v-if="m.avg !== null" class="text-[10px] font-bold tabular-nums text-muted">{{ m.avg.toFixed(1) }}</span>
                  <span
                    class="bar w-full rounded-md transition-[opacity,transform] group-hover:scale-x-110"
                    :class="{ 'opacity-35': focusedMonth !== null && focusedMonth !== m.key, 'ring-2 ring-ink ring-offset-2 ring-offset-bg': focusedMonth === m.key }"
                    :style="m.avg === null
                      ? { height: '4px', background: 'var(--line)' }
                      : { height: `${barHeight(m.avg)}%`, background: levelColor(m.avg) }"
                  />
                  <span class="text-[11px] font-semibold text-muted">{{ MONTHS[m.key]!.slice(0, 1) }}</span>
                </button>
              </div>
              <div class="grid w-full max-w-md gap-2 sm:grid-cols-2">
                <button v-if="stats.bestMonth" type="button" class="fact" :class="{ 'is-on': focusedMonth === stats.bestMonth.key }" @click="toggleFocus(`month-${stats.bestMonth.key}`)">
                  <Icon name="solar:star-bold" size="20" class="text-mood-strong" />
                  <span><span class="text-muted">Best month</span><br /><strong>{{ MONTHS[stats.bestMonth.key] }}</strong> · {{ stats.bestMonth.avg!.toFixed(1) }}</span>
                </button>
                <button v-if="stats.hardestMonth" type="button" class="fact" :class="{ 'is-on': focusedMonth === stats.hardestMonth.key }" @click="toggleFocus(`month-${stats.hardestMonth.key}`)">
                  <Icon name="solar:cloud-rain-bold" size="20" class="text-muted" />
                  <span><span class="text-muted">Toughest month</span><br /><strong>{{ MONTHS[stats.hardestMonth.key] }}</strong> · {{ stats.hardestMonth.avg!.toFixed(1) }}</span>
                </button>
              </div>
              <template v-if="focusedMonth !== null">
                <p class="font-semibold">{{ MONTHS[focusedMonth] }}</p>
                <WrappedDays :key="focus!" :dates="monthDates(focusedMonth)" :year="year" class="w-full" />
              </template>
              <p v-else class="text-[13px] text-muted">Tap a month to see its days.</p>
            </template>

            <!-- Your week -->
            <template v-else-if="chapter.id === 'weekdays' && stats.bestWeekday">
              <p class="eyebrow">Your best day of the week</p>
              <p class="big">{{ WEEKDAYS[stats.bestWeekday.key] }}</p>
              <p class="lead">averaging {{ stats.bestWeekday.avg!.toFixed(1) }} {{ moodLabel }}.</p>
              <div class="flex w-full max-w-md flex-col gap-1.5">
                <button
                  v-for="w in stats.weekdays"
                  :key="w.key"
                  type="button"
                  class="flex items-center gap-3 rounded-xl px-2 py-1 text-left transition hover:bg-surface-2"
                  :class="{ 'bg-surface-2': focus === `weekday-${w.key}` }"
                  :disabled="w.avg === null"
                  @click="toggleFocus(`weekday-${w.key}`)"
                >
                  <span class="w-10 text-sm font-semibold">{{ WEEKDAYS[w.key]!.slice(0, 3) }}</span>
                  <span class="h-3 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <span v-if="w.avg !== null" class="block h-full rounded-full" :style="{ width: `${barHeight(w.avg)}%`, background: levelColor(w.avg) }" />
                  </span>
                  <span class="w-8 text-right text-sm tabular-nums text-muted">{{ w.avg?.toFixed(1) ?? '–' }}</span>
                </button>
              </div>
              <WrappedDays v-if="focusedWeekday" :key="focus!" :dates="focusedWeekday.dates" :year="year" whole-year class="w-full" />
              <p v-else class="text-[13px] text-muted">Tap a day to light up every one of them.</p>
            </template>

            <!-- Good stretch -->
            <template v-else-if="chapter.id === 'good' && stats.longestGoodStretch">
              <p class="eyebrow">Your longest good stretch</p>
              <p class="big"><CountUp :value="stats.longestGoodStretch.dates.length" /></p>
              <p class="lead">days in a row with {{ moodLabel }} {{ stats.goodThreshold }} or {{ mainMetric?.lowerIsBetter ? 'less' : 'more' }}, {{ rangeText(stats.longestGoodStretch) }}.</p>
              <WrappedDays :dates="stats.longestGoodStretch.dates" :year="year" class="w-full" />
            </template>

            <!-- Best days -->
            <template v-else-if="chapter.id === 'best' && mainMetric">
              <p class="eyebrow">Your best days</p>
              <p class="lead">
                <strong class="text-ink">{{ stats.bestDays.length }}</strong>
                {{ stats.bestDays.length === 1 ? 'day' : 'days' }} hit {{ moodLabel }} {{ stats.bestDays[0]!.value }}.
              </p>
              <div class="flex w-full max-w-md flex-col gap-2">
                <NuxtLink
                  v-for="d in stats.bestDays.slice(0, 5)"
                  :key="d.date"
                  :to="{ path: '/', query: { date: d.date } }"
                  class="fact"
                >
                  <span class="grid size-10 shrink-0 place-items-center rounded-full font-display font-extrabold" :style="{ background: levelColor(d.value), color: levelInk(d.value) }">{{ d.value }}</span>
                  <strong class="flex-1">{{ formatDay(d.date) }}</strong>
                  <Icon name="solar:alt-arrow-right-bold" size="18" class="text-muted" />
                </NuxtLink>
              </div>
              <WrappedWhen v-if="stats.bestDays.length > 5" id="best" :dates="stats.bestDays.map(d => d.date)" :year="year" :label="`See all ${stats.bestDays.length}`" whole-year />
            </template>

            <!-- Places / habits -->
            <template v-else-if="chapter.id === 'places' || chapter.id === 'habits'">
              <p class="eyebrow">{{ chapter.id === 'places' ? 'Where you were' : 'What you did most' }}</p>
              <ol class="flex w-full max-w-md flex-col gap-2">
                <li v-for="(item, i) in (chapter.id === 'places' ? stats.topPlaces : stats.topHabits)" :key="item.label">
                  <button type="button" class="fact w-full" :class="{ 'is-on': focus === `${chapter.id}-${i}` }" @click="toggleFocus(`${chapter.id}-${i}`)">
                    <span class="grid size-8 shrink-0 place-items-center rounded-full bg-mood-soft font-display text-sm font-extrabold text-mood-strong">{{ i + 1 }}</span>
                    <span class="min-w-0 flex-1 truncate font-semibold">{{ item.label }}</span>
                    <span v-if="item.avgMood !== null" class="mood-pill" :style="{ background: levelColor(item.avgMood), color: levelInk(item.avgMood) }" :title="`Average ${moodLabel} on these days`">
                      {{ item.avgMood.toFixed(1) }}
                    </span>
                    <span class="w-16 text-right text-[13px] tabular-nums text-muted">{{ item.count }} {{ chapter.id === 'places' ? 'days' : '×' }}</span>
                  </button>
                </li>
              </ol>
              <p class="text-[13px] text-muted">Tap one to see when. The colored number is your average {{ moodLabel }} on those days.</p>
              <WrappedDays v-if="focusedItem" :key="focus!" :dates="focusedItem.dates" :year="year" whole-year class="w-full" />
            </template>

            <!-- What lifted you -->
            <template v-else-if="chapter.id === 'lifts' && mainMetric">
              <p class="eyebrow">What lifted your {{ moodLabel }}</p>
              <p class="lead">On these days your {{ moodLabel }} was better than on the rest.</p>
              <div class="flex w-full max-w-md flex-col gap-2">
                <button
                  v-for="(b, i) in stats.boosts"
                  :key="b.label"
                  type="button"
                  class="fact"
                  :class="{ 'is-on': focus === `lift-${i}` }"
                  @click="toggleFocus(`lift-${i}`)"
                >
                  <Icon :name="b.icon || (b.kind === 'place' ? 'solar:map-point-bold' : 'solar:check-square-bold')" size="20" class="text-mood-strong" />
                  <span class="min-w-0 flex-1"><strong class="truncate">{{ b.label }}</strong><br /><span class="text-[13px] text-muted">{{ b.dates.length }} days, averaging {{ b.withAvg.toFixed(1) }}</span></span>
                  <span class="font-display font-extrabold text-success">+{{ b.delta.toFixed(1) }}</span>
                </button>
              </div>
              <WrappedDays v-if="focusedLift" :key="focus!" :dates="focusedLift.dates" :year="year" whole-year class="w-full" />
              <p class="text-[12px] text-faint">Things that tend to go together, not proof that one causes the other.</p>
            </template>

            <!-- By the numbers -->
            <template v-else-if="chapter.id === 'numbers'">
              <p class="eyebrow">By the numbers</p>
              <div class="grid w-full max-w-lg gap-3 sm:grid-cols-2">
                <div v-for="n in stats.numbers" :key="n.metric.id" class="card flex flex-col gap-1 text-left">
                  <p class="eyebrow flex items-center gap-1.5">
                    <Icon v-if="n.metric.icon" :name="n.metric.icon" size="14" :style="{ color: n.metric.color }" />{{ n.metric.label }}
                  </p>
                  <p class="font-display text-3xl font-extrabold">{{ formatMetricNumber(n.avg, n.metric) }}</p>
                  <p class="text-[13px] text-muted">on average</p>
                  <div class="mt-1 flex flex-col text-[13px]">
                    <NuxtLink class="day-link" :to="{ path: '/', query: { date: n.max.date } }">High {{ formatMetricNumber(n.max.value, n.metric) }} · {{ shortDay(n.max.date) }}</NuxtLink>
                    <NuxtLink class="day-link" :to="{ path: '/', query: { date: n.min.date } }">Low {{ formatMetricNumber(n.min.value, n.metric) }} · {{ shortDay(n.min.date) }}</NuxtLink>
                  </div>
                </div>
                <div v-for="t in stats.times" :key="t.metric.id" class="card flex flex-col gap-1 text-left">
                  <p class="eyebrow flex items-center gap-1.5">
                    <Icon :name="t.metric.icon || 'solar:clock-circle-bold'" size="14" :style="{ color: t.metric.color }" />{{ t.metric.label }}
                  </p>
                  <p class="font-display text-3xl font-extrabold tabular-nums">{{ t.avg }}</p>
                  <p class="text-[13px] text-muted">usually</p>
                  <div class="mt-1 flex flex-col text-[13px]">
                    <NuxtLink class="day-link" :to="{ path: '/', query: { date: t.earliest.date } }">Earliest {{ t.earliest.time }} · {{ shortDay(t.earliest.date) }}</NuxtLink>
                    <NuxtLink class="day-link" :to="{ path: '/', query: { date: t.latest.date } }">Latest {{ t.latest.time }} · {{ shortDay(t.latest.date) }}</NuxtLink>
                  </div>
                </div>
              </div>
            </template>

            <!-- Journal -->
            <template v-else-if="chapter.id === 'journal' && stats.journal">
              <p class="eyebrow">In your words</p>
              <p class="big"><CountUp :value="stats.journal.words" /></p>
              <p class="lead">words written, over {{ stats.journal.dates.length }} days.</p>
              <p class="text-muted">
                The longest, {{ stats.journal.longest.words }} words, was on <DayLink :date="stats.journal.longest.date" />.
              </p>
              <WrappedWhen id="journal" :dates="stats.journal.dates" :year="year" whole-year />
            </template>

            <!-- At a glance -->
            <template v-else-if="chapter.id === 'summary'">
              <p class="eyebrow !text-current opacity-80">Wrapped {{ year }} at a glance</p>
              <div class="grid w-full max-w-lg grid-cols-2 gap-3">
                <button v-for="t in summaryTiles" :key="t.chapter + t.label" type="button" class="tile" @click="goTo(t.chapter)">
                  <span class="text-[11px] font-semibold tracking-[0.08em] uppercase opacity-80">{{ t.label }}</span>
                  <span class="truncate font-display text-2xl font-extrabold">{{ t.value }}</span>
                </button>
              </div>
              <div class="mt-2 flex flex-wrap justify-center gap-2">
                <button class="btn bg-white/90 text-[#2b0c12] hover:bg-white" type="button" @click="go(0)">
                  <Icon name="solar:refresh-bold" size="18" /> Watch again
                </button>
                <button class="btn bg-white/20 text-white hover:bg-white/30" type="button" @click="close">Done</button>
              </div>
            </template>
          </section>
        </Transition>
      </main>

      <!-- Step through -->
      <footer class="flex items-center gap-2 px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button class="btn btn-ghost btn-sm" type="button" :disabled="index === 0" @click="go(index - 1)">
          <Icon name="solar:alt-arrow-left-bold" size="16" /> Back
        </button>
        <p class="flex-1 truncate text-center text-[13px] text-muted">{{ chapter.title }} · {{ index + 1 }}/{{ chapters.length }}</p>
        <button class="btn btn-primary btn-sm" type="button" :disabled="index === chapters.length - 1" @click="go(index + 1)">
          Next <Icon name="solar:alt-arrow-right-bold" size="16" />
        </button>
      </footer>
    </div>

    <!-- Contents on small screens -->
    <Transition name="fade">
      <div v-if="showContents" class="overlay z-[300]" @click.self="showContents = false">
        <div class="sheet p-4" role="dialog" aria-modal="true" aria-label="Chapters">
          <div class="mb-2 flex items-center gap-1">
            <button class="icon-btn size-8" type="button" title="Previous year" :disabled="!hasYear(year - 1)" @click="setYear(year - 1)">
              <Icon name="solar:alt-arrow-left-bold" size="16" />
            </button>
            <p class="flex-1 text-center font-display text-lg font-extrabold">Wrapped {{ year }}</p>
            <button class="icon-btn size-8" type="button" title="Next year" :disabled="!hasYear(year + 1)" @click="setYear(year + 1)">
              <Icon name="solar:alt-arrow-right-bold" size="16" />
            </button>
          </div>
          <div class="overflow-y-auto">
            <ChapterList :chapters="chapters" :index="index" @go="i => { go(i); showContents = false; }" />
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { defineComponent, h, resolveComponent, type PropType } from 'vue';
import { MOOD_COLORS, moodLevel, type MoodLevel } from '~/utils/moodColors';
import { goodness } from '~/shared/scale';
import { computeWrapped, formatMetricNumber, MONTHS, WEEKDAYS, type Stretch } from '~/utils/wrapped';
import { parseLocalDateString } from '~/utils/helpers';

interface Chapter { id: string; title: string; icon: string }

const LEVELS: MoodLevel[] = [1, 2, 3, 4, 5];
const LEVEL_NAMES: Record<MoodLevel, string> = { 1: 'Rough', 2: 'Low', 3: 'Okay', 4: 'Good', 5: 'Great' };

const { entries, metricConfigs, isLoading, isConfigLoading } = useMoodly();
const { mainMetric } = useMoodTheme();
const { focus, toggleFocus } = useWrappedFocus();
const route = useRoute();
const router = useRouter();

// `?year=`, else last year during January (when the recap is still fresh), else this year
const year = computed(() => {
  const q = Number(route.query.year);
  if (Number.isInteger(q) && q > 2000) return q;
  const now = new Date();
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
});
const isFinished = computed(() => year.value < new Date().getFullYear());

const stats = computed(() => computeWrapped(year.value, entries.value, metricConfigs.value, mainMetric.value));
const moodLabel = computed(() => mainMetric.value?.label.toLowerCase() ?? 'mood');

// --- Chapters: only the ones there is something to say about ---
const chapters = computed<Chapter[]>(() => {
  const s = stats.value;
  const hasMood = !!mainMetric.value && s.avgMood !== null;
  const list: (Chapter | false)[] = [
    { id: 'intro', title: 'Your year', icon: 'solar:gift-bold' },
    { id: 'days', title: 'Showing up', icon: 'solar:calendar-mark-bold' },
    hasMood && { id: 'mood', title: `Your ${moodLabel.value}`, icon: 'solar:smile-circle-bold' },
    hasMood && { id: 'months', title: 'Month by month', icon: 'solar:chart-2-bold' },
    !!s.bestWeekday && { id: 'weekdays', title: 'Your week', icon: 'solar:calendar-minimalistic-bold' },
    (s.longestGoodStretch?.dates.length ?? 0) > 1 && { id: 'good', title: 'Good stretch', icon: 'solar:fire-bold' },
    hasMood && s.bestDays.length > 0 && { id: 'best', title: 'Best days', icon: 'solar:star-bold' },
    s.topPlaces.length > 0 && { id: 'places', title: 'Where you were', icon: 'solar:map-point-bold' },
    s.topHabits.length > 0 && { id: 'habits', title: 'What you did', icon: 'solar:check-square-bold' },
    s.boosts.length > 0 && { id: 'lifts', title: 'What lifted you', icon: 'solar:graph-up-bold' },
    s.numbers.length + s.times.length > 0 && { id: 'numbers', title: 'By the numbers', icon: 'solar:hashtag-bold' },
    !!s.journal && { id: 'journal', title: 'In your words', icon: 'solar:pen-bold' },
    { id: 'summary', title: 'At a glance', icon: 'solar:widget-bold' },
  ];
  return list.filter((c): c is Chapter => !!c);
});

// The current chapter lives in `?chapter=`, so Back from a day lands on the same slide
const index = computed(() => Math.max(0, chapters.value.findIndex(c => c.id === route.query.chapter)));
const chapter = computed(() => chapters.value[index.value]!);
const direction = ref<1 | -1>(1);
const isHero = computed(() => chapter.value.id === 'intro' || chapter.value.id === 'summary');
const scroller = ref<HTMLElement | null>(null);

function go(i: number) {
  const target = chapters.value[Math.min(Math.max(i, 0), chapters.value.length - 1)]!;
  if (target.id === chapter.value.id) return;
  direction.value = i > index.value ? 1 : -1;
  const { when: _, ...rest } = route.query;
  navigateTo({ query: { ...rest, chapter: target.id } }, { replace: true });
  scroller.value?.scrollTo({ top: 0 });
}
const goTo = (id: string) => go(chapters.value.findIndex(c => c.id === id));

const hasYear = (y: number) => entries.value.some(e => e.date.startsWith(`${y}-`));
// Keep the chapter when switching years, to compare the same thing
const setYear = (y: number) => navigateTo({ query: { year: String(y), chapter: chapter.value?.id } }, { replace: true });

function close() {
  if (window.history.state?.back) router.back();
  else navigateTo('/insights');
}

// --- Keyboard and swipe ---
const showContents = ref(false);
function onKey(e: KeyboardEvent) {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === 'ArrowRight') go(index.value + 1);
  else if (e.key === 'ArrowLeft') go(index.value - 1);
  else if (e.key === 'Escape') showContents.value ? (showContents.value = false) : close();
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));

let touch: { x: number; y: number } | null = null;
function onTouchStart(e: TouchEvent) {
  const t = e.touches[0];
  touch = t ? { x: t.clientX, y: t.clientY } : null;
}
function onTouchEnd(e: TouchEvent) {
  const t = e.changedTouches[0];
  if (!touch || !t || showContents.value) return;
  const dx = t.clientX - touch.x;
  const dy = t.clientY - touch.y;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(index.value + (dx < 0 ? 1 : -1));
  touch = null;
}

// The story covers the whole screen, so the page behind it shouldn't scroll
onMounted(() => document.documentElement.classList.add('overflow-hidden'));
onBeforeUnmount(() => document.documentElement.classList.remove('overflow-hidden'));

const wide = ref(false);
onMounted(() => { wide.value = window.matchMedia('(min-width: 1024px)').matches; });

// --- What a tap has focused on the current slide ---
const focusedLevel = computed(() => {
  const m = focus.value?.match(/^level-([1-5])$/);
  return m ? (Number(m[1]) as MoodLevel) : null;
});
const focusedMonth = computed(() => {
  const m = focus.value?.match(/^month-(\d+)$/);
  return m ? Number(m[1]) : null;
});
const focusedWeekday = computed(() => stats.value.weekdays.find(w => focus.value === `weekday-${w.key}`) ?? null);
const focusedItem = computed(() => {
  const m = focus.value?.match(/^(places|habits)-(\d+)$/);
  if (!m) return null;
  return (m[1] === 'places' ? stats.value.topPlaces : stats.value.topHabits)[Number(m[2])] ?? null;
});
const focusedLift = computed(() => {
  const m = focus.value?.match(/^lift-(\d+)$/);
  return m ? stats.value.boosts[Number(m[1])] ?? null : null;
});

/** Every day of a month, so the calendar shows the whole month; logged days are colored. */
function monthDates(month: number) {
  const days = new Date(year.value, month + 1, 0).getDate();
  return Array.from({ length: days }, (_, i) => `${year.value}-${String(month + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
}

// --- At a glance ---
const summaryTiles = computed(() => {
  const s = stats.value;
  const tiles: { label: string; value: string; chapter: string }[] = [
    { label: 'Days logged', value: String(s.daysLogged), chapter: 'days' },
  ];
  if (s.longestStreak) tiles.push({ label: 'Longest streak', value: `${s.longestStreak.dates.length} days`, chapter: 'days' });
  if (s.avgMood !== null && mainMetric.value) tiles.push({ label: `Average ${moodLabel.value}`, value: `${s.avgMood.toFixed(1)}/${mainMetric.value.max}`, chapter: 'mood' });
  if (s.bestMonth) tiles.push({ label: 'Best month', value: MONTHS[s.bestMonth.key]!, chapter: 'months' });
  if (s.bestWeekday) tiles.push({ label: 'Best weekday', value: WEEKDAYS[s.bestWeekday.key]!, chapter: 'weekdays' });
  if ((s.longestGoodStretch?.dates.length ?? 0) > 1) tiles.push({ label: 'Good stretch', value: `${s.longestGoodStretch!.dates.length} days`, chapter: 'good' });
  if (s.topPlaces[0]) tiles.push({ label: 'Top place', value: s.topPlaces[0].label, chapter: 'places' });
  if (s.topHabits[0]) tiles.push({ label: 'Top habit', value: s.topHabits[0].label, chapter: 'habits' });
  if (s.boosts[0]) tiles.push({ label: 'Biggest lift', value: s.boosts[0].label, chapter: 'lifts' });
  if (s.journal) tiles.push({ label: 'Words written', value: s.journal.words.toLocaleString('en-US'), chapter: 'journal' });
  return tiles;
});

// --- Formatting ---
const pct = (x: number) => Math.round(x * 100);
const levelColor = (value: number) => (mainMetric.value ? MOOD_COLORS[moodLevel(value, mainMetric.value)].color : 'var(--mood)');
const levelInk = (value: number) => (mainMetric.value ? MOOD_COLORS[moodLevel(value, mainMetric.value)].ink : 'var(--mood-ink)');

/** Bar size by how good the value is on its scale, never fully flat so the worst values still show. */
function barHeight(value: number) {
  return 12 + (mainMetric.value ? goodness(value, mainMetric.value) : 0.5) * 88;
}

const formatDay = (date: string) =>
  parseLocalDateString(date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const shortDay = (date: string) => parseLocalDateString(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const rangeText = (s: Stretch) => `${shortDay(s.start)} – ${shortDay(s.end)}`;

// --- Small pieces used only here ---
const DayLink = defineComponent({
  props: { date: { type: String, required: true } },
  setup(props) {
    const NuxtLink = resolveComponent('NuxtLink');
    return () => h(NuxtLink, { to: { path: '/', query: { date: props.date } }, class: 'day-link font-semibold' }, () => formatDay(props.date));
  },
});

const ChapterList = defineComponent({
  props: {
    chapters: { type: Array as PropType<Chapter[]>, required: true },
    index: { type: Number, required: true },
  },
  emits: ['go'],
  setup(props, { emit }) {
    const Icon = resolveComponent('Icon');
    return () =>
      h('nav', { class: 'flex flex-col gap-0.5', 'aria-label': 'Chapters' }, props.chapters.map((c, i) =>
        h('button', {
          type: 'button',
          class: ['flex items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold transition',
            i === props.index ? 'bg-mood text-mood-ink' : i < props.index ? 'text-ink hover:bg-surface-2' : 'text-muted hover:bg-surface-2'],
          'aria-current': i === props.index ? 'step' : undefined,
          onClick: () => emit('go', i),
        }, [h(Icon, { name: c.icon, size: '18' }), h('span', { class: 'flex-1' }, c.title)]),
      ));
  },
});

useHead({ title: () => `Wrapped ${year.value} · Moodly` });
</script>

<style scoped>
.story {
  position: fixed;
  inset: 0;
  z-index: 150;
  display: flex;
  background: var(--color-bg);
}

.slide {
  margin: 0 auto;
  display: flex;
  min-height: 100%;
  width: 100%;
  max-width: 40rem;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  padding: 1.5rem 1.25rem 2rem;
  text-align: center;
}

/* Opening and closing slides sit on the Wrapped gradient */
.hero-mode {
  color: #fff;
  background: linear-gradient(135deg, #f2a93b, #f2677a 55%, #5b6cd6);
  transition: background 0.3s;
}

.hero-mode .icon-btn,
.hero-mode .btn-ghost,
.hero-mode footer p {
  color: #fff;
}

.hero-mode .segment {
  background: rgb(255 255 255 / 0.35);
}

.hero-mode .segment.is-done,
.hero-mode .segment.is-current {
  background: #fff;
}

.big {
  font-family: var(--font-display);
  font-size: clamp(4rem, 16vw, 7rem);
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.lead {
  max-width: 26rem;
  font-size: 1.125rem;
  color: var(--color-muted);
}

.divider {
  width: 4rem;
  border-color: var(--color-line);
  margin: 0.5rem 0;
}

.fact {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  border-radius: 1rem;
  background: var(--color-surface);
  padding: 0.75rem 1rem;
  text-align: left;
  line-height: 1.3;
  transition: box-shadow 0.15s, background 0.15s;
}

.fact:hover {
  background: var(--color-surface-2);
}

.fact.is-on {
  box-shadow: 0 0 0 2px var(--color-mood);
}

.mood-pill {
  border-radius: 999px;
  padding: 0.125rem 0.5rem;
  font-size: 12px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.tile {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.25rem;
  border-radius: 1rem;
  background: rgb(255 255 255 / 0.16);
  padding: 0.875rem 1rem;
  text-align: left;
  transition: background 0.15s;
}

.tile:hover {
  background: rgb(255 255 255 / 0.26);
}

:deep(.day-link) {
  color: var(--color-mood-strong);
  text-decoration: underline;
  text-decoration-color: color-mix(in oklab, var(--color-mood-strong) 35%, transparent);
  text-underline-offset: 3px;
}

.segment {
  height: 6px;
  flex: 1;
  border-radius: 999px;
  background: var(--color-line);
  transition: background 0.2s, transform 0.15s;
}

.segment:hover {
  transform: scaleY(1.6);
}

.segment.is-done {
  background: color-mix(in oklab, var(--color-mood-strong) 55%, transparent);
}

.segment.is-current {
  background: var(--color-mood-strong);
}

.next-enter-active,
.next-leave-active,
.prev-enter-active,
.prev-leave-active {
  transition: opacity 0.2s, transform 0.25s cubic-bezier(0.2, 0.8, 0.3, 1);
}

.next-enter-from,
.prev-leave-to {
  opacity: 0;
  transform: translateX(32px);
}

.next-leave-to,
.prev-enter-from {
  opacity: 0;
  transform: translateX(-32px);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .next-enter-active,
  .next-leave-active,
  .prev-enter-active,
  .prev-leave-active {
    transition: opacity 0.15s;
    transform: none;
  }
}
</style>
