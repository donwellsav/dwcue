import type { AudioItem, CardItem, PlaylistItem } from '~/types/project';

/**
 * A card's own music player. It plays the songs ticked on one playlist card
 * through the engine's normal outputs (Main faders, meters, limiter), with
 * each song's playlist settings (in/out, level, fades). It is not a cue:
 * it never appears as playing, never changes Play Next and never starts cues.
 * Auto-play starts it when its card goes on; it always stops when its card
 * goes off.
 */
const ownerUuid = ref('');
const queue = ref<string[]>([]);
const index = ref(0);
const playing = ref(false);
const position = ref(0);
const error = ref('');
let poller: ReturnType<typeof setInterval> | undefined;
let installed = false;

function shuffled<T>(list: T[]) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}

export function cardMusicSelection(item: CardItem): string[] {
  if (item.musicUuids) return item.musicUuids;
  return item.linkedMediaUuid ? [item.linkedMediaUuid] : [];
}

export function useCardMusic() {
  const { currentProject, findItemByUuid } = useProject();
  const server = useLiveplayServer();

  function leaves(item: PlaylistItem | null | undefined, out: AudioItem[] = []) {
    if (!item) return out;
    if (item.type === 'audio') out.push(item as AudioItem);
    else if (item.type === 'group') for (const child of item.children) leaves(child, out);
    return out;
  }
  /** Ticked songs in playlist order; a ticked group means all of its songs. */
  function tracksFor(card: CardItem) {
    const picked = new Set(cardMusicSelection(card));
    const out: AudioItem[] = [];
    const walk = (items: PlaylistItem[]) => {
      for (const item of items) {
        if (picked.has(item.uuid)) leaves(item, out);
        else if (item.type === 'group') walk(item.children);
      }
    };
    walk(currentProject.value?.items ?? []);
    return [...new Map(out.map(track => [track.uuid, track])).values()];
  }
  const current = computed(() => {
    const item = queue.value[index.value] ? findItemByUuid(queue.value[index.value]!) : null;
    return item?.type === 'audio' ? item as AudioItem : null;
  });
  const inPoint = (track: AudioItem) => track.inPoint || 0;
  const outPoint = (track: AudioItem) => track.outPoint || track.duration || 0;
  async function engine(body?: Record<string, unknown>) { return server.cardMusic(body); }
  function stopPolling() { if (poller) { clearInterval(poller); poller = undefined; } }
  /** Follow the engine copy: playhead, and the next song after a natural end. */
  function startPolling() {
    stopPolling();
    poller = setInterval(async () => {
      try {
        const state = await engine();
        if (!state.active) { finish(); return; }
        position.value = state.playheadSec ?? position.value;
        playing.value = state.transport === 'playing';
        if (state.transport === 'ended') await advance();
        else if (state.transport === 'stopped') finish();
      } catch { /* transient: the next poll retries */ }
    }, 250);
  }
  async function load(track: AudioItem) {
    error.value = '';
    position.value = inPoint(track);
    const owner = findItemByUuid(ownerUuid.value);
    await engine({ action: 'play', itemUuid: track.uuid, ownerUuid: ownerUuid.value, volumeDb: owner?.type === 'card' ? (owner as CardItem).musicVolumeDb ?? 0 : 0 });
    playing.value = true;
    startPolling();
  }
  async function advance() {
    if (index.value + 1 >= queue.value.length) {
      const owner = findItemByUuid(ownerUuid.value);
      if (owner?.type === 'card' && (owner as CardItem).musicLoop && queue.value.length) {
        // Loop: start over (reshuffled when shuffle is on).
        if ((owner as CardItem).musicShuffle) queue.value = shuffled(queue.value);
        index.value = 0;
        if (current.value) await load(current.value).catch(cause => { error.value = cause instanceof Error ? cause.message : String(cause); finish(); });
        return;
      }
      await engine({ action: 'stop', fade: false }).catch(() => {}); finish(); return;
    }
    index.value++;
    if (current.value) await load(current.value).catch(cause => { error.value = cause instanceof Error ? cause.message : String(cause); finish(); });
  }
  function finish() {
    stopPolling();
    playing.value = false;
    index.value = 0;
    if (current.value) position.value = inPoint(current.value);
  }
  /** Start this card's music from the first ticked song (or resume it). */
  async function play(card: CardItem) {
    try {
      if (ownerUuid.value === card.uuid && poller && !playing.value) {
        await engine({ action: 'resume' }); playing.value = true; return;
      }
      const tracks = tracksFor(card);
      if (!tracks.length) { error.value = 'Tick at least one song.'; return; }
      ownerUuid.value = card.uuid;
      queue.value = card.musicShuffle ? shuffled(tracks.map(track => track.uuid)) : tracks.map(track => track.uuid);
      index.value = 0;
      await load(current.value ?? tracks[0]!);
    } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); finish(); }
  }
  function pause() { void engine({ action: 'pause' }).then(() => { playing.value = false; }).catch(() => {}); }
  /** Stop with the playing song's own stop fade (the engine applies it). */
  function stop(fade = true) {
    finish();
    void engine({ action: 'stop', fade }).catch(() => {});
  }
  function skip(card: CardItem) {
    if (ownerUuid.value !== card.uuid || !queue.value.length) return play(card);
    return advance();
  }
  /** Change the card music level live. The engine applies it only when this
   *  card's music is the one playing, so it also works after a window reload
   *  that lost track of which card started the music. */
  function setVolume(card: CardItem, volumeDb: number) {
    void engine({ action: 'volume', volumeDb, ownerUuid: card.uuid }).catch(() => {});
  }
  function seek(seconds: number) {
    position.value = seconds;
    void engine({ action: 'seek', seconds }).catch(() => {});
  }
  /** Follow the card cues: auto-play on, always stop when the owner goes off. */
  function install() {
    if (installed) return;
    installed = true;
    const { activeCues } = useAudioEngine();
    const onCards = computed(() => [...activeCues.value.keys()].filter(uuid => findItemByUuid(uuid)?.type === 'card'));
    watch(onCards, (now, before = []) => {
      if (ownerUuid.value && !now.includes(ownerUuid.value)) stop();
      for (const uuid of now) {
        if (before.includes(uuid)) continue;
        const card = findItemByUuid(uuid);
        if (card?.type === 'card' && card.autoPlayMusic !== false && cardMusicSelection(card).length) void play(card as CardItem);
      }
    });
    watch(() => currentProject.value, () => { stop(false); ownerUuid.value = ''; queue.value = []; });
  }
  return { ownerUuid, queue, index, playing, position, error, current, tracksFor, play, pause, stop, skip, seek, setVolume, install, inPoint, outPoint };
}
