import { computed, effectScope, ref } from 'vue';
import english from '../../locales/en.json';
import { createLocalization, type LocaleInfo } from '~/utils/localization';

// One catalog/cache/watcher per renderer, not per consuming component.
const availableLocalesData = ref<LocaleInfo[]>([]);
export const availableLocales = computed(() => availableLocalesData.value);
let shared: ReturnType<typeof createLocalization> | undefined;

export const useLocalization = () => {
  const currentLocale = useState<string>('locale', () => 'en');
  shared ??= effectScope(true).run(() => createLocalization(currentLocale, availableLocalesData, {
    bridge: () => import.meta.client ? window.electronAPI : undefined,
    saved: () => localStorage.getItem('liveplay-locale'),
    persist: code => localStorage.setItem('liveplay-locale', code),
    report: error => console.error('Failed to load locale:', error),
    // Keep English readable on the first paint while the IPC catalog loads.
    fallback: english,
  }))!;
  if (import.meta.client) void shared.initialize();
  return { t: shared.t, currentLocale, setLocale: shared.setLocale, noteServerLocale: shared.noteServerLocale, availableLocales, getDirection: shared.getDirection };
};
