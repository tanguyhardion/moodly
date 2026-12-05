import type { DailyEntry, MetricDataMap } from "~/types";
import { moodlyBackendService } from "~/utils/moodly-backend";
import { generateId, getCurrentDateString } from "~/utils/helpers";

const entries = ref<DailyEntry[]>([]);
const isLoading = ref(false);
const isInitialized = ref(false);
const ALERT_CHECK_HOUR_THRESHOLD = 17;
const ALERTS_SENT_SESSION_KEY = "moodly-entry-alerts-sent";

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
      entries.value = data;
      isInitialized.value = true;
    } catch (error) {
      console.error("Failed to load entries:", error);
    } finally {
      isLoading.value = false;
    }
  };

  const saveEntry = async (date: string, data: MetricDataMap) => {
    try {
      const existing = getEntryByDate(date);
      const saved = await moodlyBackendService.saveEntry({
        id: existing?.id ?? generateId(),
        date,
        data,
      });

      // Update local cache
      const idx = entries.value.findIndex(e => e.date === date);
      if (idx >= 0) {
        entries.value[idx] = saved;
      } else {
        entries.value.unshift(saved);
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
      entries.value = entries.value.filter(e => e.id !== id);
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
    getEntryByDate,
  };
}
