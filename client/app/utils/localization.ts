import { computed, ref, watch, type Ref } from 'vue';

export interface LocaleInfo { code: string; name: string; direction: string }
interface LocaleBridge {
  getAvailableLocales(): Promise<LocaleInfo[]>;
  getLocaleData(code: string): Promise<Record<string, unknown>>;
  getSystemLocale?(): Promise<string>;
  updateMenuLanguage?(code: string): unknown;
}

/** One renderer's catalog, successful messages and in-flight requests. */
export function createLocalization(
  currentLocale: Ref<string>,
  catalog: Ref<LocaleInfo[]>,
  options: {
    bridge: () => LocaleBridge | undefined;
    saved: () => string | null;
    persist: (code: string) => void;
    report: (error: unknown) => void;
    fallback?: Record<string, unknown>;
  },
) {
  const messages = ref(new Map<string, Record<string, unknown>>());
  const pending = new Map<string, Promise<void>>();
  let catalogRequest: Promise<void> | null = null;
  let initialization: Promise<boolean> | null = null;
  let revision = 0;
  const supports = (code: unknown): code is string => typeof code === 'string'
    && catalog.value.some(locale => locale.code === code);

  function loadCatalog(): Promise<void> {
    if (catalogRequest) return catalogRequest;
    catalogRequest = Promise.resolve().then(async () => {
      const bridge = options.bridge();
      if (!bridge) throw new Error('Locale bridge unavailable');
      const list = await bridge.getAvailableLocales();
      if (!Array.isArray(list) || !list.some(locale => locale.code === 'en')) {
        throw new Error('Locale catalog is missing English');
      }
      catalog.value = list;
    }).catch(error => { catalogRequest = null; throw error; });
    return catalogRequest;
  }

  async function load(code: string): Promise<void> {
    await loadCatalog();
    if (!supports(code) || messages.value.has(code)) return;
    const existing = pending.get(code);
    if (existing) return existing;
    const request = Promise.resolve().then(async () => {
      const data = await options.bridge()!.getLocaleData(code);
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`Invalid locale: ${code}`);
      messages.value.set(code, data);
    }).finally(() => { pending.delete(code); });
    pending.set(code, request);
    return request;
  }

  const report = (error: unknown) => options.report(error);
  const persist = (code: string) => { try { options.persist(code); } catch { /* private storage */ } };
  watch(currentLocale, code => {
    revision++;
    // The server can assign the ref directly. Load that tree without writing
    // back to the ref, so inbound changes never bounce to the engine.
    void Promise.all([load('en'), load(code)]).catch(report);
  }, { flush: 'sync' });

  function setLocale(code: string): void {
    const requested = ++revision;
    void loadCatalog().then(() => {
      if (requested !== revision || !supports(code)) return;
      if (currentLocale.value === code) {
        // Also serves as an explicit retry after a transient data failure.
        void Promise.all([load('en'), load(code)]).catch(report);
      } else {
        currentLocale.value = code;
      }
      persist(code);
    }).catch(report);
  }

  function initialize(): Promise<boolean> {
    if (!options.bridge()) return Promise.resolve(false);
    if (initialization) return initialization;
    const started = revision;
    initialization = (async () => {
      await loadCatalog();
      await load('en');
      // A server snapshot/user selection arriving during initialization wins.
      if (revision !== started) return true;
      let saved: string | null = null;
      try { saved = options.saved(); } catch { /* private storage */ }
      let selected = supports(currentLocale.value) && currentLocale.value !== 'en' ? currentLocale.value : saved;
      if (!supports(selected)) {
        try { selected = await options.bridge()!.getSystemLocale?.() ?? 'en'; }
        catch (error) { report(error); selected = 'en'; }
      }
      if (revision !== started) return true;
      const code = supports(selected) ? selected : 'en';
      // Install the selection before awaiting its messages. A late request
      // cannot replace a newer selection; English fills the gap meanwhile.
      currentLocale.value = code;
      persist(code);
      void Promise.resolve(options.bridge()!.updateMenuLanguage?.(code)).catch(report);
      await load(code);
      return true;
    })().catch(error => {
      initialization = null;
      report(error);
      return false;
    });
    return initialization;
  }

  function lookup(locale: Record<string, unknown> | undefined, keys: string[]): string | null {
    let value: unknown = locale;
    for (const key of keys) {
      if (key === '_metadata' || !value || typeof value !== 'object'
        || !Object.hasOwn(value, key)) return null;
      value = (value as Record<string, unknown>)[key];
    }
    return typeof value === 'string' ? value : null;
  }

  function t(key: string, params?: Record<string, string | number>): string {
    const keys = key.split('.');
    let result = lookup(messages.value.get(currentLocale.value), keys)
      ?? lookup(messages.value.get('en'), keys) ?? lookup(options.fallback, keys) ?? key;
    for (const [param, value] of Object.entries(params ?? {})) {
      result = result.replace(`{${param}}`, String(value));
    }
    return result;
  }

  return {
    currentLocale, t, setLocale, initialize,
    // A same-value snapshot is still authoritative over pending saved/system detection.
    noteServerLocale: () => { revision++; },
    availableLocales: computed(() => catalog.value),
    getDirection: () => catalog.value.find(locale => locale.code === currentLocale.value)?.direction || 'ltr',
  };
}
