import type { AudioItem, CardItem, PlaylistItem } from '~/types/project';

export type PlaylistMedia = AudioItem | CardItem;

/** Groups are containers, not playable targets; retain depth-first show order. */
export function firstPlaylistMedia(item: PlaylistItem | null | undefined): PlaylistMedia | null {
  if (!item) return null;
  if (item.type === 'audio' || item.type === 'card') return item;
  if (item.type === 'group') {
    for (const child of item.children) {
      const media = firstPlaylistMedia(child);
      if (media) return media;
    }
  }
  return null;
}

export function followingPlaylistMedia(item: { index: number[] }, findItemByIndex: (index: number[]) => PlaylistItem | null) {
  let index = [...item.index];
  if (!index.length || index.some(part => part < 0)) return null;
  while (index.length) {
    index[index.length - 1]++;
    const next = firstPlaylistMedia(findItemByIndex(index));
    if (next) return next;
    // The last child in a group advances after that group (and its parents).
    index = index.slice(0, -1);
  }
  return null;
}
