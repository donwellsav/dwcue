import type { CardDocument } from '~/types/card';
import type { CardAssignmentContext, CardDestination } from './useCardAssignments';
import { createCardDocument } from '../../electron/card-document.mjs';

export interface CardEditRequest {
  token: string;
  context: CardAssignmentContext;
  document: CardDocument;
}

/** Navigation intent only: never Apply, select a picture, or operate a clock. */
export function useCardEditRequest() {
  const request = useState<CardEditRequest | null>('cards-edit-request', () => null);
  const editing = useState<CardAssignmentContext | null>('cards-edit-destination', () => null);
  const assignments = useCardAssignments();
  const { openCards } = useWorkspaceTab();
  function open(destination: CardDestination, fresh: boolean) {
    const context = assignments.capture(destination);
    const assigned = assignments.picture(destination).card;
    const document = fresh || !assigned ? createCardDocument() : JSON.parse(JSON.stringify(assigned)) as CardDocument;
    request.value = { token: crypto.randomUUID(), context, document };
    openCards();
  }
  return { request, editing, open };
}
