<template>
  <!-- On <body>, so the Today page's swipe gesture never sees touches in here -->
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="promptOpen" class="overlay" :style="{ paddingBottom: `${keyboard}px` }" @click.self="cancel">
        <form class="sheet gap-4 p-6" role="dialog" aria-modal="true" aria-labelledby="vault-title" @submit.prevent="submit">
          <div class="flex items-start gap-3">
            <span class="grid size-11 shrink-0 place-items-center rounded-full bg-mood-soft text-mood-strong">
              <Icon name="solar:lock-keyhole-minimalistic-bold" size="24" />
            </span>
            <div class="min-w-0 flex-1">
              <h2 id="vault-title" class="text-xl font-extrabold">Unlock your notes</h2>
              <p class="text-sm text-muted">They're encrypted on this device. Enter your password to read or write them.</p>
            </div>
            <button class="icon-btn" type="button" title="Cancel" @click="cancel">
              <Icon name="solar:close-circle-bold" size="24" />
            </button>
          </div>

          <input
            ref="input"
            v-model="password"
            type="password"
            pattern="[0-9]*"
            inputmode="numeric"
            placeholder="Password"
            aria-label="Password"
            autocomplete="current-password"
            class="input h-14 bg-surface-2 text-center text-xl tracking-[0.3em]"
            :class="{ 'ring-2 ring-danger': error }"
            @input="error = ''"
          />
          <p v-if="error" class="flex items-center gap-1.5 text-sm font-medium text-danger">
            <Icon name="solar:danger-circle-bold" size="18" class="shrink-0" />
            {{ error }}
          </p>

          <button type="submit" class="btn btn-primary h-14 text-base" :disabled="!password || busy">
            <Icon :name="busy ? 'svg-spinners:ring-resize' : 'solar:lock-keyhole-unlocked-bold'" size="20" />
            {{ busy ? "Unlocking…" : "Unlock" }}
          </button>
        </form>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
const { promptOpen, unlock, settlePrompt } = useVault();

const password = ref("");
const error = ref("");
const busy = ref(false);
const input = ref<HTMLInputElement | null>(null);

// Mobile keyboards can cover the page without resizing it, hiding the Unlock button.
// Lift the sheet by however much of the layout viewport the keyboard takes up.
const keyboard = ref(0);
function syncKeyboard() {
  const vv = window.visualViewport;
  keyboard.value = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
}
onMounted(() => {
  window.visualViewport?.addEventListener("resize", syncKeyboard);
  window.visualViewport?.addEventListener("scroll", syncKeyboard);
});
onBeforeUnmount(() => {
  window.visualViewport?.removeEventListener("resize", syncKeyboard);
  window.visualViewport?.removeEventListener("scroll", syncKeyboard);
});

watch(promptOpen, (open) => {
  if (!open) return;
  password.value = "";
  error.value = "";
  syncKeyboard();
  nextTick(() => input.value?.focus());
});

async function submit() {
  busy.value = true;
  try {
    await unlock(password.value);
    settlePrompt(true);
  } catch (e) {
    const message = (e as Error).message;
    error.value = /invalid master password/i.test(message) ? "That didn't work. Try again." : message;
    password.value = "";
    nextTick(() => input.value?.focus());
  } finally {
    busy.value = false;
  }
}

function cancel() {
  if (!busy.value) settlePrompt(false);
}
</script>
