import { onMounted, onBeforeUnmount, shallowRef, ref } from 'vue';
import type { AssignedCardTimers, CardDocument, CardSnapshot, CardStatus } from '~/types/card';

/** Native state only. Editor history belongs to the draft, not this clock feed. */
export function useCardStudio() {
  const active = shallowRef<CardDocument | null>(null);
  const snapshot = shallowRef<CardSnapshot | null>(null);
  const outputSelected = ref(false);
  const assignedTimers = shallowRef<AssignedCardTimers>({ session: null, timers: [] });
  const error = ref('');
  const connected = ref(false);
  let disposed = false;
  const removers: (() => void)[] = [];
  let changes = 0;
  let timerChanges = 0;
  function receive(status: CardStatus) {
    outputSelected.value = status.outputSelected === true;
    active.value = status.document;
    snapshot.value = status.snapshot;
    connected.value = true;
  }
  onMounted(async () => {
    const api = window.cardStudio;
    if (!api) { error.value = 'Video Card editing requires the native DonWells Cue app.'; return; }
    removers.push(api.onChanged(status => { changes++; receive(status); }));
    removers.push(api.onTimers(value => { snapshot.value = value; }));
    removers.push(api.onAssignedTimers(value => { timerChanges++; assignedTimers.value = value; }));
    const timerGeneration = timerChanges;
    void api.assignedStatus().then(value => {
      if (!disposed && timerGeneration === timerChanges) assignedTimers.value = value;
    }).catch(cause => { if (!disposed) error.value = String(cause); });
    const generation = changes;
    try {
      const status = await api.status();
      if (!disposed && generation === changes) receive(status);
    } catch (cause) { if (!disposed) error.value = String(cause); }
  });
  onBeforeUnmount(() => { disposed = true; removers.forEach(remove => remove()); });
  return { active, snapshot, outputSelected, connected, error, assignedTimers };
}
