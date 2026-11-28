import { toRaw } from 'vue';

/** Card documents are data-only. Unwrap Vue proxies before native structuredClone. */
export function cloneCardData<T>(value: T): T {
  return structuredClone(toRaw(value));
}
