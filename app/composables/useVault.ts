import type { DailyEntry, TextMetricConfig } from '~/types';
import { moodlyBackendService } from '~/utils/moodly-backend';
import { deriveMasterKey, deriveMetricKey, generateSalt, isSealed, open } from '~/utils/vault';
import { useEntries } from './useEntries';
import { useMetricConfig } from './useMetricConfig';

/** Notes lock again after this long without a tap or keystroke. */
const IDLE_LOCK_MS = 15 * 60 * 1000;

// The master key lives in memory only: a reload, logout or idle timeout locks the notes again
const master = shallowRef<CryptoKey | null>(null);
const salt = ref<string | null>(null);
/** Opened notes by `<date>|<metric id>`. Replaced (never mutated) so views recompute. */
const opened = shallowRef<Record<string, string>>({});
const metricKeys = new Map<string, CryptoKey>();

const promptOpen = ref(false);
let promptResolvers: Array<(unlocked: boolean) => void> = [];

let idleTimer: ReturnType<typeof setTimeout> | null = null;
let activityBound = false;

const isUnlocked = computed(() => master.value !== null);

export function noteKey(date: string, metricId: string): string {
  return `${date}|${metricId}`;
}

function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = master.value ? setTimeout(lock, IDLE_LOCK_MS) : null;
}

function bindActivity() {
  if (activityBound || typeof window === 'undefined') return;
  activityBound = true;
  for (const type of ['pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(type, () => { if (master.value) resetIdleTimer(); }, { passive: true });
  }
}

function lock() {
  master.value = null;
  opened.value = {};
  metricKeys.clear();
  resetIdleTimer();
}

async function keyFor(metricId: string): Promise<CryptoKey> {
  if (!master.value) throw new Error('Notes are locked');
  let key = metricKeys.get(metricId);
  if (!key) {
    key = await deriveMetricKey(master.value, metricId);
    metricKeys.set(metricId, key);
  }
  return key;
}

function setOpened(updates: Record<string, string>) {
  opened.value = { ...opened.value, ...updates };
}

/** Opens every sealed note of `entries`; throws if any can't be opened (wrong password). */
async function openEntries(entries: DailyEntry[]): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const entry of entries) {
    for (const [metricId, value] of Object.entries(entry.data)) {
      if (isSealed(value)) found[noteKey(entry.date, metricId)] = await open(await keyFor(metricId), value, entry.date, metricId);
    }
  }
  return found;
}

/** The salt shared by every encrypted metric, from the configs; null when none is encrypted yet. */
function configuredSalt(): string | null {
  const { metricConfigs } = useMetricConfig();
  const metric = metricConfigs.value.find((m): m is TextMetricConfig => m.type === 'text' && !!m.encrypted);
  return metric?.encrypted?.salt ?? null;
}

/**
 * Derives the key from the password and opens every note. `verified` skips the server check
 * for a password the server just accepted (the login itself).
 */
async function unlock(password: string, options: { verified?: boolean } = {}): Promise<void> {
  const { loadConfig } = useMetricConfig();
  const { loadEntries, rawEntries, protectNotes } = useEntries();
  await Promise.all([loadConfig(), loadEntries()]);

  if (!options.verified) await moodlyBackendService.verifyPassword(password);

  const nextSalt = configuredSalt() ?? generateSalt();
  const nextMaster = await deriveMasterKey(password, nextSalt);

  // Keys are derived from the new master while it isn't published yet, so a failure leaves the notes locked
  const previousMaster = master.value;
  master.value = nextMaster;
  metricKeys.clear();
  try {
    const found = await openEntries(rawEntries.value);
    salt.value = nextSalt;
    opened.value = found;
  } catch (error) {
    master.value = previousMaster;
    metricKeys.clear();
    throw new Error("Couldn't open your notes with this password. Did it change since they were written?");
  }

  bindActivity();
  resetIdleTimer();
  // Notes written before the metric was protected are sealed now
  void protectNotes().catch((error) => console.error('Failed to encrypt existing notes:', error));
}

/** Logging in with the password unlocks the notes too, when there are any to protect. */
async function unlockAfterLogin(password: string): Promise<void> {
  try {
    const { loadConfig } = useMetricConfig();
    await loadConfig();
    if (configuredSalt()) await unlock(password, { verified: true });
  } catch (error) {
    console.error('Failed to unlock notes after login:', error);
  }
}

/** Opens the password dialog and resolves with whether the notes ended up unlocked. */
function requestUnlock(): Promise<boolean> {
  if (master.value) return Promise.resolve(true);
  promptOpen.value = true;
  return new Promise((resolve) => promptResolvers.push(resolve));
}

function settlePrompt(unlocked: boolean) {
  promptOpen.value = false;
  const resolvers = promptResolvers;
  promptResolvers = [];
  resolvers.forEach((resolve) => resolve(unlocked));
}

/** The salt a newly protected metric should use: the one the existing notes were sealed with. */
function saltForNewMetric(): string {
  return salt.value ?? configuredSalt() ?? generateSalt();
}

export function useVault() {
  return {
    isUnlocked,
    opened,
    promptOpen,
    unlock,
    unlockAfterLogin,
    lock,
    requestUnlock,
    settlePrompt,
    saltForNewMetric,
    keyFor,
    setOpened,
  };
}
