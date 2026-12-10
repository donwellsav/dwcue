import type { CardPattern } from '../../electron/card-pattern.mjs';
export type CardModuleKind = 'text' | 'timer' | 'clock' | 'image' | 'video' | 'shape' | 'group' | 'pattern';
export interface CardFont { source: 'builtin' | 'local'; family: string; version: string }
export interface CardTypography {
  font: CardFont; size: number; minSize: number; weight: number; italic: boolean;
  color: string; align: 'left' | 'center' | 'right' | 'justify'; verticalAlign: 'top' | 'center' | 'bottom';
  lineHeight: number; letterSpacing: number; fit: 'fixed' | 'shrink' | 'box'; tabular: boolean;
  strokeColor: string; strokeWidth: number; shadowColor: string; shadowBlur: number; shadowX: number; shadowY: number;
}
export interface CardModule {
  id: string; kind: CardModuleKind; name: string; x: number; y: number; width: number; height: number;
  rotation: number; scaleX: number; scaleY: number; skewX: number; skewY: number;
  opacity: number; visible: boolean; locked: boolean;
  warp: { mode: 'none' | 'arc' | 'perspective'; amount: number; corners: number[] };
  text: string; runs: { text: string; typography: CardTypography }[]; timerId: string; assetId: string;
  fit: 'contain' | 'cover' | 'fill'; fill: string; borderColor: string; borderWidth: number; radius: number;
  clockFormat: '24h' | '12h' | 'analog'; timeZone: string;
  timerFormat: 'auto' | 'hms' | 'ms' | 'seconds' | 'stacked' | 'bar' | 'ring';
  colorMode: 'project' | 'custom' | 'fixed'; bands: { startSeconds: number; color: string }[];
  animation: { kind: 'none' | 'pulse' | 'pan' | 'gradient'; duration: number };
  children: CardModule[]; typography: CardTypography; pattern?: CardPattern;
}
export interface CardTimerDefinition {
  id: string; name: string; mode: 'countdown' | 'countup' | 'target'; durationSeconds: number;
  targetEpochMs: number; endBehavior: 'hold' | 'overtime';
  /** Flash the timer display once it reaches zero. */
  endFlash?: boolean;
}
export interface CardAsset { id: string; name: string; mime: string; data: string }
export interface CardDocument {
  version: number; id: string; name: string; width: number; height: number; outputFit: 'height' | 'contain';
  modules: CardModule[]; timers: CardTimerDefinition[]; assets: CardAsset[];
  /** Seconds each "Background image" part shows before the next (slideshow); missing/0 = off. */
  slideshowSeconds?: number;
  /** Fade the card in and out on output (seconds); missing/0 = cut. */
  fadeSeconds?: number;
  /** Background (matte) colour filling the whole card, behind every part; missing = black. */
  background?: string;
}
export interface CardTimerSnapshot {
  id: string; runId: string; mode: CardTimerDefinition['mode']; running: boolean; valueMs: number;
  durationMs: number; targetEpochMs: number; endBehavior: CardTimerDefinition['endBehavior'];
}
export type CardPlaybackOrigin = 'playlist' | 'quickplay' | 'designer';
export interface CardSnapshot { cardId: string | null; sampledEpochMs: number; origin?: CardPlaybackOrigin; timers: CardTimerSnapshot[] }
export interface CardStatus { document: CardDocument | null; snapshot: CardSnapshot; outputSelected: boolean }
export interface CardPresetEntry { key: string; name: string; error: string | null }
export interface AssignedCardTimerTarget { session: string; key: string; cardId: string; runId: string }
export interface AssignedCardTimers { session: string | null; timers: { key: string; runId: string; active: boolean; snapshot: CardSnapshot }[] }
export interface CardStudioBridge {
  status(): Promise<CardStatus>;
  assignedStatus(): Promise<AssignedCardTimers>;
  assignedTimer(target: AssignedCardTimerTarget, id: string, action: 'start' | 'pause' | 'reset' | 'adjust' | 'set', seconds?: number): Promise<AssignedCardTimers>;
  syncAssigned(session: string | null, scopes: { key: string; card: CardDocument | null | undefined; playing: boolean }[], enabled: boolean): Promise<void>;
  onAssignedTimers(callback: (state: AssignedCardTimers) => void): () => void;
  selectOutput(selected: boolean): Promise<CardStatus>;
  stopPlayback(): Promise<CardStatus>;
  apply(document: CardDocument, origin?: CardPlaybackOrigin): Promise<CardStatus>;
  playCue(document: CardDocument, origin: CardPlaybackOrigin, startTimers?: boolean): Promise<CardStatus>;
  timer(id: string, action: 'start' | 'pause' | 'reset' | 'adjust' | 'set', seconds: number | undefined, expectedCardId: string, expectedTimerRunId: string): Promise<CardSnapshot>;
  importCard(purpose?: 'draft' | 'playlist'): Promise<CardDocument | null>;
  exportCard(document: CardDocument): Promise<boolean>;
  savePreset(document: CardDocument, existingKey?: string): Promise<string>;
  listPresets(): Promise<CardPresetEntry[]>;
  recallPreset(key: string): Promise<CardDocument>;
  importMedia(): Promise<CardAsset | null>;
  onChanged(callback: (status: CardStatus) => void): () => void;
  onTimers(callback: (snapshot: CardSnapshot) => void): () => void;
}
declare global { interface Window { cardStudio?: CardStudioBridge } }
