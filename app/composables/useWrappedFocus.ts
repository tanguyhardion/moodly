/** The Wrapped story's open "See when" panel or selected list item, kept in `?when=`. */
export function useWrappedFocus() {
  const route = useRoute();
  const focus = computed(() => (typeof route.query.when === 'string' ? route.query.when : null));
  const setFocus = (id: string | null) => {
    const { when: _, ...rest } = route.query;
    navigateTo({ query: id ? { ...rest, when: id } : rest }, { replace: true });
  };
  const toggleFocus = (id: string) => setFocus(focus.value === id ? null : id);
  return { focus, setFocus, toggleFocus };
}
