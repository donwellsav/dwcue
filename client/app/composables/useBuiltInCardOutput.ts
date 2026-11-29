import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import { createTestCardConfig, type TestCardConfig } from '../../electron/test-card-config.mjs';

interface BuiltInCardOutputOptions {
  error: Ref<string>;
  active?: Ref<boolean>;
  autoStart?: boolean;
  describeError?: (error: unknown) => string;
  onStatus?: (status: VideoOutputStatus, forceConfig: boolean) => void;
}

/** One writer for built-in card state shared by Settings and Cards. */
export function useBuiltInCardOutput(options: BuiltInCardOutputOptions) {
  const status = ref<VideoOutputStatus | null>(null);
  const config = ref<TestCardConfig>(createTestCardConfig());
  const canRetry = ref(false);
  const describeError = options.describeError ?? (error => String(error));
  let writing = false;
  let localIntent = false;
  let pending: TestCardConfig | null = null;
  let disposed = false;
  let revision = 0;
  let offStatus: (() => void) | undefined;

  function receive(next: VideoOutputStatus, forceConfig = false) {
    revision++;
    options.onStatus?.(next, forceConfig);
    status.value = next;
    if (writing && !forceConfig) return;
    if (forceConfig || !localIntent) {
      config.value = createTestCardConfig(next.testCardConfig);
      if (forceConfig) localIntent = false;
    }
  }
  async function refresh() {
    const api = window.electronAPI?.videoOutput;
    if (!api) return;
    const expected = revision;
    try {
      const next = await api.status();
      if (!disposed && expected === revision) receive(next);
    } catch (error) { if (!disposed) options.error.value = describeError(error); }
  }
  async function setTestCard(show: boolean) {
    const api = window.electronAPI?.videoOutput;
    if (!api) return;
    options.error.value = '';
    try {
      await api.setTestCard(show);
      receive(await api.status());
    }
    catch (error) { options.error.value = describeError(error); }
  }
  async function setEnabledFromEvent(event: Event) {
    const input = event.target as HTMLInputElement;
    await setTestCard(input.checked);
    input.checked = status.value?.testCard === true;
  }
  async function drain() {
    const api = window.electronAPI?.videoOutput;
    if (!api || writing || disposed) return;
    writing = true;
    try {
      while (pending && !disposed) {
        const next = pending;
        pending = null;
        canRetry.value = false;
        options.error.value = '';
        try {
          const result = await api.setTestCardConfig(next);
          if (!disposed) {
            receive(result);
            if (!pending) {
              config.value = createTestCardConfig(result.testCardConfig);
              localIntent = false;
            }
          }
        } catch (error) {
          if (!disposed) {
            options.error.value = describeError(error);
            canRetry.value = pending === null;
          }
        }
      }
    } finally { writing = false; }
  }
  function updateConfig(next: TestCardConfig) {
    const normalized = createTestCardConfig(next);
    canRetry.value = false;
    config.value = normalized;
    localIntent = true;
    pending = normalized;
    void drain();
  }
  function retry() {
    if (canRetry.value && !writing && !disposed) updateConfig(config.value);
  }

  onMounted(() => {
    if (options.autoStart === false) return;
    const api = window.electronAPI?.videoOutput;
    if (api) offStatus = api.onStatus(receive);
    if (options.active?.value !== false) void refresh();
  });
  if (options.autoStart !== false && options.active) {
    watch(options.active, active => { if (active) void refresh(); });
  }
  onBeforeUnmount(() => {
    disposed = true;
    offStatus?.();
    pending = null;
  });
  return { status, config, canRetry, receive, refresh, setTestCard, setEnabledFromEvent, updateConfig, retry };
}
