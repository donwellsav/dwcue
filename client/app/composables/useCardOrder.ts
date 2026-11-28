import { computed, onMounted, ref, type Ref } from 'vue';

/** Operator order is a preference, not a change to a card or its output. */
export function useCardOrder(key: string, choices: Ref<string[]>) {
  const saved = ref<string[]>([]);
  const ordered = computed(() => {
    const available = new Set(choices.value);
    const known = [...new Set(saved.value)].filter(id => available.has(id));
    const placed = new Set(known);
    return [...known, ...choices.value.filter(id => !placed.has(id))];
  });
  onMounted(() => {
    try { const value: unknown = JSON.parse(localStorage.getItem(key) || '[]'); if (Array.isArray(value)) saved.value = value.filter((id): id is string => typeof id === 'string'); } catch { /* A damaged preference uses the supplied order. */ }
  });
  function move(id: string, target: string) {
    const next = [...ordered.value];
    const from = next.indexOf(id); const to = next.indexOf(target);
    if (from < 0 || to < 0 || from === to) return;
    next.splice(from, 1); next.splice(to, 0, id); saved.value = next;
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Order remains usable for this session. */ }
  }
  function step(id: string, direction: -1 | 1) { const ids = ordered.value; const target = ids[ids.indexOf(id) + direction]; if (target !== undefined) move(id, target); }
  return { ordered, move, step };
}
