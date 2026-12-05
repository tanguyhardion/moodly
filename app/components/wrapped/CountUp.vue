<template>
  <span class="tabular-nums">{{ shown.toFixed(decimals ?? 0) }}</span>
</template>

<script setup lang="ts">
/** A number that counts up from zero when it appears, for the Wrapped story. */
const props = defineProps<{ value: number; decimals?: number }>();

const shown = ref(0);
let frame = 0;

function animate() {
  cancelAnimationFrame(frame);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    shown.value = props.value;
    return;
  }
  const from = 0;
  const start = performance.now();
  const duration = 900;
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    shown.value = from + (props.value - from) * (1 - Math.pow(1 - t, 3));
    if (t < 1) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

onMounted(animate);
watch(() => props.value, animate);
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>
