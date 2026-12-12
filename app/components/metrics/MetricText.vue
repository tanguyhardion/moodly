<template>
  <div v-if="isLocked" class="flex flex-col gap-2">
    <MetricHeader :config="config" />
    <button
      type="button"
      class="flex min-h-24 w-full flex-col items-center justify-center gap-1.5 rounded-2xl bg-surface-2 px-4 py-5 text-muted transition hover:bg-mood-soft"
      @click="unlock"
    >
      <Icon name="solar:lock-keyhole-bold" size="24" />
      <span class="text-sm font-semibold">Locked. Enter your password to read or write.</span>
    </button>
  </div>
  <div v-else class="flex flex-col gap-2">
    <MetricHeader :config="config">
      <Icon v-if="config.encrypted" name="solar:lock-keyhole-unlocked-bold" size="16" class="text-faint" title="Encrypted with your password" />
      <span v-if="config.maxLength" class="text-xs font-medium tabular-nums" :class="charCountWarn ? 'text-warning' : 'text-faint'">
        {{ charCount }} / {{ config.maxLength }}
      </span>
    </MetricHeader>
    <textarea
      v-if="config.multiline"
      :value="currentValue"
      :placeholder="config.placeholder ?? 'Write something…'"
      :maxlength="config.maxLength"
      :aria-label="config.label"
      class="input min-h-24 resize-y"
      rows="3"
      @input="handleInput"
    ></textarea>
    <input
      v-else
      type="text"
      :value="currentValue"
      :placeholder="config.placeholder ?? 'Write something…'"
      :maxlength="config.maxLength"
      :aria-label="config.label"
      class="input"
      @input="handleInput"
    />
  </div>
</template>
<script setup lang="ts">
import type { TextMetricConfig, MetricValue } from '~/types';

const props = defineProps<{
  config: TextMetricConfig;
  modelValue: MetricValue;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

const { isUnlocked, requestUnlock } = useVault();
const isLocked = computed(() => !!props.config.encrypted && !isUnlocked.value);
const unlock = () => { void requestUnlock(); };

const currentValue = computed(() => {
  const v = props.modelValue;
  return typeof v === 'string' ? v : '';
});

const charCount = computed(() => currentValue.value.length);
const charCountWarn = computed(() =>
  props.config.maxLength ? charCount.value >= props.config.maxLength * 0.9 : false
);

function handleInput(e: Event) {
  emit('update:modelValue', (e.target as HTMLInputElement | HTMLTextAreaElement).value);
}
</script>
