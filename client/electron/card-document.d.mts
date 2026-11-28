import type { CardDocument, CardModule, CardModuleKind } from '../app/types/card.js';
export const CARD_DOCUMENT_VERSION: number;
export const CARD_MODULE_KINDS: readonly CardModuleKind[];
export const MAX_CARD_FILE_BYTES: number;
export function createCardModule(kind: CardModuleKind, moduleId?: string): CardModule;
export function createCardDocument(name?: string): CardDocument;
export function validateCardDocument(input: unknown): CardDocument;
export function serializeCardDocument(input: unknown): string;
export function parseCardDocument(contents: string): CardDocument;
