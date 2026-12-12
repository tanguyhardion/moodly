import type { DailyEntry, MetricDataMap, MetricValue, TextMetricConfig } from "~/types";
import { moodlyBackendService } from "~/utils/moodly-backend";
import { generateId, getCurrentDateString } from "~/utils/helpers";
import { isSealed, open, seal } from "~/utils/vault";
import { noteKey, useVault } from "./useVault";
import { useMetricConfig } from "./useMetricConfig";

/** Entries as stored: protected notes are still sealed. Only this file reads them. */
const rawEntries = ref<DailyEntry[]>([]);
const isLoading = ref(false);
const isInitialized = ref(false);
const ALERT_CHECK_HOUR_THRESHOLD = 17;
const ALERTS_SENT_SESSION_KEY = "moodly-entry-alerts-sent";

function encryptedMetricIds(): Set<string> {
  const { metricConfigs } = useMetricConfig();
  return new Set(
    metricConfigs.value.filter((m): m is TextMetricConfig => m.type === "text" && !!m.encrypted).map((m) => m.id),
  );
}

/**
 * What the app sees of an entry: sealed notes are opened while the notes are unlocked and
 * null while locked. Notes of a protected metric that aren't sealed yet (written before it
 * was protected) are hidden while locked too.
 */
const entries = computed<DailyEntry[]>(() => {
  const { opened, isUnlocked } = useVault();
  const protectedIds = encryptedMetricIds();
  const unlocked = isUnlocked.value;

  return rawEntries.value.map((entry) => {
    let data = entry.data;
    for (const [metricId, value] of Object.entries(entry.data)) {
      let shown: MetricValue | undefined;
      if (isSealed(value)) shown = opened.value[noteKey(entry.date, metricId)] ?? null;
      else if (!unlocked && protectedIds.has(metricId) && typeof value === "string" && value !== "") shown = null;
      else continue;
      if (data === entry.data) data = { ...entry.data };
      data[metricId] = shown;
    }
    return data === entry.data ? entry : { ...entry, data };
  });
});

function shouldCheckEntryAlerts(date: string): boolean {
  if (typeof window === "undefined") return false;
  const now = new Date();
  if (date !== getCurrentDateString(now)) return false;
  if (now.getHours() < ALERT_CHECK_HOUR_THRESHOLD) return false;
  return !sessionStorage.getItem(ALERTS_SENT_SESSION_KEY);
}

export function useEntries() {
  const getEntryByDate = (date: string): DailyEntry | undefined => {
    return entries.value.find(e => e.date === date);
  };

  const loadEntries = async (force = false) => {
    if (isInitialized.value && !force) return;
    isLoading.value = true;
    try {
      const data = await moodlyBackendService.getEntries();
      await openNewNotes(data);
      rawEntries.value = data;
      isInitialized.value = true;
    } catch (error) {
      console.error("Failed to load entries:", error);
    } finally {
      isLoading.value = false;
    }
  };

  /** Opens the sealed notes of freshly fetched entries, when the notes are unlocked. */
  const openNewNotes = async (fetched: DailyEntry[]) => {
    const { isUnlocked, keyFor, setOpened } = useVault();
    if (!isUnlocked.value) return;
    const found: Record<string, string> = {};
    for (const entry of fetched) {
      for (const [metricId, value] of Object.entries(entry.data)) {
        if (isSealed(value)) found[noteKey(entry.date, metricId)] = await open(await keyFor(metricId), value, entry.date, metricId);
      }
    }
    setOpened(found);
  };

  /**
   * What goes to the server: notes of protected metrics are sealed in the browser. While
   * locked (or when a value wasn't loaded) the stored note is sent back untouched, so saving
   * the rest of a day can never wipe a note that couldn't be read.
   */
  const sealEntryData = async (date: string, data: MetricDataMap): Promise<{ payload: MetricDataMap; sealed: Record<string, string> }> => {
    const { isUnlocked, keyFor } = useVault();
    const stored = rawEntries.value.find(e => e.date === date)?.data ?? {};
    const protectedIds = encryptedMetricIds();
    const payload: MetricDataMap = { ...data };
    const sealed: Record<string, string> = {};

    // Notes of metrics no longer in the configuration stay as stored
    for (const [metricId, value] of Object.entries(stored)) {
      if (isSealed(value) && !protectedIds.has(metricId)) payload[metricId] = value;
    }

    for (const metricId of protectedIds) {
      const value = data[metricId];
      if (isUnlocked.value && typeof value === "string") {
        payload[metricId] = value === "" ? "" : await seal(await keyFor(metricId), value, date, metricId);
        if (value !== "") sealed[noteKey(date, metricId)] = value;
      } else if (metricId in stored) {
        payload[metricId] = stored[metricId]!;
      } else {
        delete payload[metricId];
      }
    }
    return { payload, sealed };
  };

  /**
   * Writes already-prepared data for each given entry, then refreshes the stored copies.
   * Used to seal or open notes in bulk when a metric gets (or loses) its protection.
   */
  const rewriteEntries = async (changes: Array<{ entry: DailyEntry; data: MetricDataMap }>) => {
    for (const { entry, data } of changes) {
      const saved = await moodlyBackendService.saveEntry({ id: entry.id, date: entry.date, data });
      const idx = rawEntries.value.findIndex(e => e.id === entry.id);
      if (idx >= 0) rawEntries.value[idx] = saved;
    }
  };

  /** Seals notes of protected metrics that were written before protection (needs unlocked notes). */
  const protectNotes = async () => {
    const { isUnlocked, keyFor, setOpened } = useVault();
    if (!isUnlocked.value) return;
    const protectedIds = encryptedMetricIds();
    const changes: Array<{ entry: DailyEntry; data: MetricDataMap }> = [];
    const found: Record<string, string> = {};
    for (const entry of rawEntries.value) {
      let data: MetricDataMap | null = null;
      for (const metricId of protectedIds) {
        const value = entry.data[metricId];
        if (typeof value !== "string" || value === "" || isSealed(value)) continue;
        data ??= { ...entry.data };
        data[metricId] = await seal(await keyFor(metricId), value, entry.date, metricId);
        found[noteKey(entry.date, metricId)] = value;
      }
      if (data) changes.push({ entry, data });
    }
    if (!changes.length) return;
    // Shown from the cache first, so the text never flickers to "locked" while saving
    setOpened(found);
    await rewriteEntries(changes);
  };

  /** Writes the notes of the given metrics back as plain text, ahead of dropping their protection. */
  const unprotectNotes = async (metricIds: string[]) => {
    const { isUnlocked, keyFor } = useVault();
    if (!isUnlocked.value) throw new Error("Notes are locked");
    const changes: Array<{ entry: DailyEntry; data: MetricDataMap }> = [];
    for (const entry of rawEntries.value) {
      let data: MetricDataMap | null = null;
      for (const metricId of metricIds) {
        const value = entry.data[metricId];
        if (!isSealed(value)) continue;
        data ??= { ...entry.data };
        data[metricId] = await open(await keyFor(metricId), value, entry.date, metricId);
      }
      if (data) changes.push({ entry, data });
    }
    await rewriteEntries(changes);
  };

  const saveEntry = async (date: string, data: MetricDataMap) => {
    try {
      const existing = rawEntries.value.find(e => e.date === date);
      const { payload, sealed } = await sealEntryData(date, data);
      const saved = await moodlyBackendService.saveEntry({
        id: existing?.id ?? generateId(),
        date,
        data: payload,
      });

      // What was just written is already open, so it needn't be decrypted again
      useVault().setOpened(sealed);

      // Update local cache
      const idx = rawEntries.value.findIndex(e => e.date === date);
      if (idx >= 0) {
        rawEntries.value[idx] = saved;
      } else {
        rawEntries.value.unshift(saved);
      }

      // A reminder still sitting in the notification tray is stale now; if the check-in is
      // only partly done, the next hourly nudge brings it back. Time reminders (tag
      // `time-reminder-<metric id>`) go once the value they ask for is saved
      navigator.serviceWorker?.ready
        .then((registration) => registration.getNotifications())
        .then((notifications) => notifications.forEach((n) => {
          const timeMetric = n.tag.startsWith("time-reminder-") ? n.tag.slice("time-reminder-".length) : null;
          const logged = timeMetric !== null && typeof data[timeMetric] === "string" && data[timeMetric] !== "";
          if (n.tag === "daily-reminder" || logged) n.close();
        }))
        .catch(() => {});

      // Check and send email alerts for this entry (non-blocking)
      if (shouldCheckEntryAlerts(date)) {
        moodlyBackendService.checkEntryAlerts(date)
          .then(() => {
            sessionStorage.setItem(ALERTS_SENT_SESSION_KEY, "true");
          })
          .catch(alertError => {
            console.error("Failed to check entry alerts:", alertError);
          });
      }

      return saved;
    } catch (error) {
      console.error("Failed to save entry:", error);
      throw error;
    }
  };

  const deleteEntry = async (id: string) => {
    try {
      await moodlyBackendService.deleteEntry(id);
      rawEntries.value = rawEntries.value.filter(e => e.id !== id);
    } catch (error) {
      console.error("Failed to delete entry:", error);
      throw error;
    }
  };

  const reloadEntries = async () => {
    await loadEntries(true);
  };

  return {
    entries,
    isLoading,
    isInitialized,
    loadEntries,
    saveEntry,
    deleteEntry,
    reloadEntries,
    rawEntries,
    protectNotes,
    unprotectNotes,
    getEntryByDate,
  };
}
