import { MOOD_COLORS, moodLevel, type MoodLevel } from '~/utils/moodColors';

const DEFAULT_LEVEL: MoodLevel = 4;

// Set by the Today screen while an entry is being edited, so the tint follows the main metric live.
const liveMoodValue = ref<number | null>(null);

export function useMoodTheme() {
  const { entries, mainMetric } = useMoodly();

  /** Level of the main metric in the entry being edited, else in the most recent entry that has it. */
  const currentLevel = computed<MoodLevel>(() => {
    const metric = mainMetric.value;
    if (!metric) return DEFAULT_LEVEL;
    if (liveMoodValue.value != null) return moodLevel(liveMoodValue.value, metric);

    const latest = [...entries.value]
      .sort((a, b) => b.date.localeCompare(a.date))
      .find(e => typeof e.data[metric.id] === 'number');
    return latest ? moodLevel(latest.data[metric.id] as number, metric) : DEFAULT_LEVEL;
  });

  /** Hex of the current mood color, for chart libraries that need a literal color. */
  const moodColor = computed(() => MOOD_COLORS[currentLevel.value].color);

  const setLiveMoodValue = (value: number | null) => {
    liveMoodValue.value = value;
  };

  /** Applies the tint to <html>. Call once from the layout. */
  const applyMoodTheme = () => {
    watchEffect(() => {
      const { color, ink } = MOOD_COLORS[currentLevel.value];
      const root = document.documentElement.style;
      root.setProperty('--mood', color);
      root.setProperty('--mood-ink', ink);
    });
  };

  return { mainMetric, currentLevel, moodColor, setLiveMoodValue, applyMoodTheme };
}
