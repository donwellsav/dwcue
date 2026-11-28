import type { AudioItem, PlaylistItem } from '../types/project';
import type { CueSheetEndBehavior, CueSheetItem, CueSheetQuickPlay } from '../types/cueSheet';
import { buildQuickPlayCells } from './quickPlays';

type PlaylistEntry = PlaylistItem;

// Played length as the playlist row shows it: trimmed by the in/out points.
const playedSeconds = (item: AudioItem): number =>
  (item.outPoint || item.duration) - (item.inPoint || 0);

/**
 * Copy what the cue sheet prints out of the open show: plain values only (no
 * reactive proxies, waveforms or file paths), ready to cross IPC.
 */
export function cueSheetContents(
  items: readonly PlaylistEntry[],
  standaloneItems: readonly AudioItem[] = [],
): { items: CueSheetItem[]; quickPlays: CueSheetQuickPlay[] } {
  const paths = new Map<string, number[]>();
  const index = (source: readonly PlaylistEntry[], parent: number[]): void => {
    source.forEach((item, position) => {
      const path = [...parent, position];
      paths.set(item.uuid, path);
      if (item.type === 'group') index(item.children, path);
    });
  };
  index(items, []);

  const endBehavior = (item: AudioItem | import('../types/project').GroupItem): CueSheetEndBehavior => {
    const end = item.endBehavior;
    const action = end?.action ?? '';
    const target = action === 'goto-item' ? paths.get(end?.targetUuid ?? '')
      : action === 'goto-index' ? end?.targetIndex
        : undefined;
    return target?.length ? { action, targetIndex: [...target] } : { action };
  };

  const row = (item: PlaylistEntry): CueSheetItem => {
    if (item.type === 'group') return {
      type: 'group', displayName: item.displayName, note: item.note ?? '',
      groupGainDb: item.groupGainDb ?? 0, endBehavior: endBehavior(item), children: item.children.map(row),
    };
    if (item.type === 'card') return { type: 'card', displayName: item.displayName, note: item.note ?? '' };
    return {
      type: 'audio', displayName: item.displayName, note: item.note ?? '',
      duration: playedSeconds(item), volume: item.volume, endBehavior: endBehavior(item),
    };
  };

  const quickPlays: CueSheetQuickPlay[] = [];
  buildQuickPlayCells(items, standaloneItems).forEach((item, slot) => {
    if (!item) return;
    quickPlays.push({
      slot: slot + 1, displayName: item.displayName, duration: playedSeconds(item),
      volume: item.volume, endBehavior: endBehavior(item),
    });
  });

  return { items: items.map(row), quickPlays };
}
