import type { ComputedRef, InjectionKey } from 'vue';

// The Vue tree survives window adoption; its DOM owner does not stay the same.
export const operatorDocumentKey: InjectionKey<ComputedRef<Document>> = Symbol('operator-document');
