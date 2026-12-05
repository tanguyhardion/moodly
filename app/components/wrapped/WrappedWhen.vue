<template>
  <div class="flex flex-col items-center gap-3">
    <button type="button" class="btn btn-secondary btn-sm" :aria-expanded="open" @click="open = !open">
      <Icon :name="open ? 'solar:alt-arrow-up-bold' : 'solar:calendar-search-bold'" size="16" />
      {{ open ? 'Hide days' : label ?? 'See when' }}
    </button>
    <WrappedDays v-if="open" class="w-full" :dates="dates" :year="year" :whole-year="wholeYear" />
  </div>
</template>

<script setup lang="ts">
/**
 * A "See when" button that opens the days behind a stat.
 * Which one is open lives in `?when=` so it is still open after visiting a day and coming back.
 */
const props = defineProps<{ id: string; dates: string[]; year: number; label?: string; wholeYear?: boolean }>();

const { focus, setFocus } = useWrappedFocus();
const open = computed({
  get: () => focus.value === props.id,
  set: (v: boolean) => setFocus(v ? props.id : null),
});
</script>
