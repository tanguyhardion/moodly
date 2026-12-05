import type { MetricConfig } from '~/types';
import { findMainMetric } from '~/shared/scale';
import { moodlyBackendService } from '~/utils/moodly-backend';

const metricConfigs = ref<MetricConfig[]>([]);
/** The user's chosen main metric; see `mainMetric` for the one actually in effect. */
const mainMetricId = ref<string | null>(null);
const isConfigLoaded = ref(false);
const isConfigLoading = ref(false);

export function useMetricConfig() {
  const loadConfig = async (force = false) => {
    if (isConfigLoaded.value && !force) return;
    isConfigLoading.value = true;
    try {
      const result = await moodlyBackendService.getMetricConfig();
      metricConfigs.value = (result.metrics ?? []).sort((a, b) => a.order - b.order);
      mainMetricId.value = result.mainMetricId ?? null;
      isConfigLoaded.value = true;
    } catch (error) {
      console.error('Failed to load metric config:', error);
      metricConfigs.value = [];
    } finally {
      isConfigLoading.value = false;
    }
  };

  /** Saves the metrics and, when given, a new main metric (else the current one is kept). */
  const saveConfig = async (metrics: MetricConfig[], newMainMetricId: string | null = mainMetricId.value) => {
    try {
      await moodlyBackendService.saveMetricConfig(metrics, newMainMetricId);
      metricConfigs.value = [...metrics].sort((a, b) => a.order - b.order);
      mainMetricId.value = newMainMetricId;
    } catch (error) {
      console.error('Failed to save metric config:', error);
      throw error;
    }
  };

  const hasMetrics = computed(() => metricConfigs.value.length > 0);

  /** The scale metric the app revolves around: the chosen one, else the first scale metric. */
  const mainMetric = computed(() => findMainMetric(metricConfigs.value, mainMetricId.value));

  /** Group metrics by their `group` field. Ungrouped metrics go under '' */
  const groupedMetrics = computed(() => {
    const groups = new Map<string, MetricConfig[]>();
    for (const m of metricConfigs.value) {
      const key = m.group ?? '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(m);
    }
    return groups;
  });

  return {
    metricConfigs,
    isConfigLoaded,
    isConfigLoading,
    loadConfig,
    saveConfig,
    hasMetrics,
    groupedMetrics,
    mainMetricId,
    mainMetric,
  };
}
