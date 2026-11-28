import type { AudioItem } from '~/types/project';
import type { CardDocument } from '~/types/card';
import { validateCardDocument } from '../../electron/card-document.mjs';
import { cardRenderingProblems, resolveCardProjectColors } from '~/utils/cardRendering';
import { prepareCardFonts } from '~/utils/cardFonts';
import { prepareCardImages } from '~/utils/cardImages';
import { cardPictureKey } from '~/utils/cardPicture';

export type CardDestination = 'playlist' | 'playlist-all' | `group:${string}` | `cue:${string}` | `card-item:${string}`;
export interface CardAssignmentContext {
  destination: CardDestination;
  epoch: number;
  session: string;
  url: string;
  label: string;
  baseline: string;
}

/** One guarded write path for destination pickers and the retained designer. */
export function useCardAssignments() {
  const { currentProject, projectEpoch, projectHydrationStatus, getAllItemsFlat, findItemByUuid, commitCardPicture, saveProject, autoSaveEnabled } = useProject();
  const server = useLiveplayServer();
  const unavailable = computed(() => !currentProject.value || !server.connected || server.cueStartsBlocked || projectHydrationStatus.value !== 'ready');
  function audioCues() {
    return getAllItemsFlat().filter((item): item is AudioItem => item.type === 'audio');
  }
  function bulkBaseline() {
    return audioCues().map(item => `${item.uuid}:${cardPictureKey({ card: item.card ?? null, image: item.imagePath || '' })}`).join('|');
  }
  function target(destination: CardDestination) {
    if (destination === 'playlist' || destination === 'playlist-all') return null;
    const separator = destination.indexOf(':');
    const kind = destination.slice(0, separator);
    if (separator < 1 || (kind !== 'group' && kind !== 'cue' && kind !== 'card-item')) throw new Error('Unknown card destination.');
    const item = findItemByUuid(destination.slice(separator + 1));
    const expectedType = kind === 'group' ? 'group' : kind === 'cue' ? 'audio' : 'card';
    if (!item || item.type !== expectedType) throw new Error('This card destination is no longer in the show.');
    return item;
  }
  function picture(destination: CardDestination) {
    if (!currentProject.value) throw new Error('Open a show before assigning a card.');
    if (destination === 'playlist-all') return { card: null, image: '' };
    const item = target(destination);
    return item ? { card: item.card ?? null, image: 'imagePath' in item ? item.imagePath || '' : '' }
      : { card: currentProject.value.settings.videoStandbyCard ?? null, image: currentProject.value.settings.videoStandbyImage || '' };
  }
  function capture(destination: CardDestination): CardAssignmentContext {
    if (unavailable.value || !server.projectSessionId) throw new Error('Wait for the show connection before assigning a card.');
    if (destination === 'playlist-all') {
      return { destination, epoch: projectEpoch.value, session: server.projectSessionId, url: server.serverUrl,
        label: 'All audio in playlist', baseline: bulkBaseline() };
    }
    const item = target(destination);
    return { destination, epoch: projectEpoch.value, session: server.projectSessionId, url: server.serverUrl,
      label: item?.displayName || 'Playlist', baseline: cardPictureKey(picture(destination)) };
  }
  function isCurrent(context: CardAssignmentContext, checkPicture = true) {
    if (unavailable.value || projectEpoch.value !== context.epoch || server.projectSessionId !== context.session || server.serverUrl !== context.url) return false;
    if (context.destination === 'playlist-all') return !checkPicture || bulkBaseline() === context.baseline;
    try { const current = picture(context.destination); return !checkPicture || cardPictureKey(current) === context.baseline; } catch { return false; }
  }
  async function prepare(design: CardDocument | null, targetDocument?: Document) {
    const snapshot = design ? resolveCardProjectColors(validateCardDocument(JSON.parse(JSON.stringify(design))) as CardDocument,
      currentProject.value?.settings.countdownColorBands) : null;
    if (snapshot) {
      const problems = cardRenderingProblems(snapshot);
      if (problems.length) throw new Error(problems.join(' '));
      const fonts = await prepareCardFonts(snapshot, targetDocument);
      if (fonts.errors.length) throw new Error(fonts.errors.join(' '));
      const imageErrors = await prepareCardImages(snapshot, targetDocument);
      if (imageErrors.length) throw new Error(imageErrors.join(' '));
    }
    return snapshot;
  }
  async function assign(context: CardAssignmentContext, design: CardDocument | null, targetDocument?: Document, clearImage = false) {
    if (!isCurrent(context)) throw new Error('The show or assigned picture changed. Reopen this destination before replacing it.');
    const snapshot = design ? await prepare(design, targetDocument) : null;
    if (!isCurrent(context)) throw new Error('The show or assigned picture changed while preparing the card. Nothing was replaced.');
    await commitCardPicture(context, snapshot, clearImage);
    context.baseline = cardPictureKey(picture(context.destination));
    if (!await saveProject()) throw new Error('Card assigned, but the show could not be saved. Save the show to keep it.');
    if (!isCurrent(context, false)) throw new Error('The show changed after the assignment.');
    return `${snapshot ? 'Card assigned to' : 'Card removed from'} ${context.label}${autoSaveEnabled.value ? '' : ' · Save the show to keep this change'}`;
  }
  async function assignAll(context: CardAssignmentContext, design: CardDocument | null, targetDocument?: Document, progress?: (completed: number, total: number) => void) {
    if (context.destination !== 'playlist-all') throw new Error('Choose all audio in playlist for bulk assignment.');
    const cues = audioCues();
    if (!cues.length) throw new Error('There are no audio cues in this playlist.');
    if (!isCurrent(context)) throw new Error('The playlist changed. Reopen it before assigning all cards.');
    const snapshot = await prepare(design, targetDocument);
    const contexts = cues.map(cue => capture(`cue:${cue.uuid}`));
    for (const destination of contexts) {
      if (!isCurrent(destination)) throw new Error('The playlist or a cue picture changed while preparing the card. Nothing was replaced.');
    }
    let completed = 0;
    try {
      for (const [index, destination] of contexts.entries()) {
        await commitCardPicture(destination, snapshot, true, index === 0);
        completed++;
        progress?.(completed, contexts.length);
      }
    } catch (cause) {
      // Completed assignments are real native writes. Persist those and make the
      // partial result explicit instead of pretending the whole playlist failed.
      if (completed) {
        await saveProject().catch(() => false);
        context.baseline = bulkBaseline();
      }
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`${completed} of ${contexts.length} cue pictures were replaced before the error: ${reason}`);
    }
    if (!await saveProject()) throw new Error('Cards assigned, but the show could not be saved. Save the show to keep them.');
    context.baseline = bulkBaseline();
    if (!isCurrent(context, false)) throw new Error('The show changed after bulk assignment.');
    return `${snapshot ? 'Card assigned to' : 'Card removed from'} all ${completed} audio cues${autoSaveEnabled.value ? '' : ' · Save the show to keep this change'}`;
  }
  return { unavailable, capture, picture, isCurrent, assign, assignAll };
}
