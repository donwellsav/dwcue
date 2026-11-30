import type { AudioItem, CardItem, PlaylistItem } from '~/types/project';

/**
 * A card's own music player. It plays the songs ticked on one playlist card,
 * with each song's playlist settings (in/out, level, fades). It is not a cue:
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
let audio: HTMLAudioElement | null = null;
let context: AudioContext | null = null;
let gain: GainNode | null = null;
let fadingOut = false;
let installed = false;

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
  function url(track: AudioItem) {
    const params = new URLSearchParams({ item_uuid: track.uuid, source_revision: '1' });
    if (server.projectSessionId) params.set('project_session_id', String(server.projectSessionId));
    if (server.effectiveAccessToken) params.set('access_token', String(server.effectiveAccessToken));
    return `${String(server.serverUrl || '').replace(/\/+$/, '')}/api/media?${params}`;
  }
  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = 'auto';
    audio.crossOrigin = 'anonymous';
    context = new AudioContext();
    gain = context.createGain();
    context.createMediaElementSource(audio).connect(gain).connect(context.destination);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', () => void advance());
    audio.addEventListener('error', () => { if (audio?.src) { error.value = `${current.value?.displayName ?? 'Song'} could not be played.`; void advance(); } });
    audio.addEventListener('play', () => { playing.value = true; });
    audio.addEventListener('pause', () => { playing.value = false; });
    return audio;
  }
  function level(track: AudioItem) { return Math.max(0, Math.min(2, Number.isFinite(track.volume) ? track.volume : 1)); }
  function ramp(to: number, seconds: number) {
    if (!gain || !context) return;
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(to, now + Math.max(0.01, seconds));
  }
  function onTime() {
    const track = current.value;
    if (!audio || !track) return;
    position.value = audio.currentTime;
    const end = outPoint(track);
    // The song's own end fade before its out point, then on to the next song.
    if (!fadingOut && track.stopFade > 0 && end - audio.currentTime <= track.stopFade) { fadingOut = true; ramp(0, end - audio.currentTime); }
    if (end > 0 && audio.currentTime >= end) void advance();
  }
  async function load(track: AudioItem, autoplay: boolean) {
    const element = ensureAudio();
    fadingOut = false;
    error.value = '';
    element.src = url(track);
    element.currentTime = inPoint(track);
    position.value = inPoint(track);
    if (!autoplay) return;
    await context?.resume();
    if (gain) gain.gain.value = track.playFade > 0 ? 0 : level(track);
    await element.play();
    if (track.playFade > 0) ramp(level(track), track.playFade);
  }
  async function advance() {
    if (index.value + 1 >= queue.value.length) { finish(); return; }
    index.value++;
    if (current.value) await load(current.value, true).catch(cause => { error.value = String(cause); });
  }
  function finish() {
    audio?.pause();
    playing.value = false;
    index.value = 0;
    if (current.value) position.value = inPoint(current.value);
  }
  /** Start this card's music from the first ticked song (or resume it). */
  async function play(card: CardItem) {
    try {
      if (ownerUuid.value === card.uuid && audio?.src && current.value && !playing.value) {
        await context?.resume();
        if (gain) gain.gain.value = level(current.value);
        await audio.play();
        return;
      }
      const tracks = tracksFor(card);
      if (!tracks.length) { error.value = 'Tick at least one song.'; return; }
      ownerUuid.value = card.uuid;
      queue.value = tracks.map(track => track.uuid);
      index.value = 0;
      await load(tracks[0]!, true);
    } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
  }
  function pause() { audio?.pause(); }
  /** Stop with the playing song's own stop fade. */
  function stop(fade = true) {
    const track = current.value;
    const seconds = fade && playing.value && track ? Math.max(0, track.fadeOutDuration || 0) : 0;
    const element = audio;
    const owner = ownerUuid.value;
    if (seconds > 0 && element) {
      ramp(0, seconds);
      setTimeout(() => { if (ownerUuid.value === owner && element === audio) finish(); }, seconds * 1000);
    } else finish();
  }
  function skip(card: CardItem) {
    if (ownerUuid.value !== card.uuid || !queue.value.length) return play(card);
    return advance();
  }
  function seek(seconds: number) {
    if (audio && current.value) { audio.currentTime = seconds; position.value = seconds; }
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
  return { ownerUuid, queue, index, playing, position, error, current, tracksFor, play, pause, stop, skip, seek, install, inPoint, outPoint };
}
