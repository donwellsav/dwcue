<template>
  <div v-if="active" class="level-check-bar" role="region" :aria-label="t('levelCheck.title')">
    <div class="level-check-bar__lead">
      <span class="material-symbols-rounded level-check-bar__icon" aria-hidden="true">graphic_eq</span>
      <span class="level-check-bar__title">{{ t('levelCheck.title') }}</span>
      <span v-if="items.length" class="level-check-bar__progress">
        {{ t('levelCheck.progress', { index: index + 1, total: items.length }) }}
      </span>
    </div>

    <div class="level-check-bar__cue" :class="{ 'level-check-bar__cue--live': playing }">
      <span class="level-check-bar__cue-name">{{ currentItem?.displayName ?? '—' }}</span>
      <span v-if="currentWindow" class="level-check-bar__peak mono">
        peak {{ formatTime(currentWindow.peakAt) }}
      </span>
    </div>

    <div class="level-check-bar__actions">
      <button
        type="button"
        class="lc-btn"
        :disabled="index <= 0"
        :title="t('levelCheck.prev')"
        :aria-label="t('levelCheck.prev')"
        @click="prev"
      >
        <span class="material-symbols-rounded" aria-hidden="true">skip_previous</span>
      </button>
      <button
        type="button"
        class="lc-btn lc-btn--primary"
        :disabled="!currentItem"
        :title="t(playing ? 'actions.stop' : 'levelCheck.replay')"
        :aria-label="t(playing ? 'actions.stop' : 'levelCheck.replay')"
        @click="playing ? stopCurrent() : playCurrent()"
      >
        <span class="material-symbols-rounded" aria-hidden="true">{{ playing ? 'stop' : 'play_arrow' }}</span>
      </button>
      <button
        type="button"
        class="lc-btn"
        :disabled="index >= items.length - 1"
        :title="t('levelCheck.next')"
        :aria-label="t('levelCheck.next')"
        @click="next"
      >
        <span class="material-symbols-rounded" aria-hidden="true">skip_next</span>
      </button>
      <button
        type="button"
        class="lc-btn lc-btn--exit"
        :title="t('levelCheck.exit')"
        :aria-label="t('levelCheck.exit')"
        @click="exit"
      >
        <span class="material-symbols-rounded" aria-hidden="true">close</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { isTextEntry } from '~/utils/textEntry';
const { t } = useLocalization();
const {
  active, index, items, currentItem, currentWindow, playing,
  exit, next, prev, playCurrent, stopCurrent,
} = useLevelCheck();

const formatTime = (seconds: number): string => {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

// Capture phase so these keys win over the QuickPlay/playback hotkeys while the
// bar is up. Keys are deliberately NOT the show-critical ones — Escape and
// Space must keep reaching panic and play-next during a check: R replays,
// [ / ] walk cues, Q exits. Letter keys only fire unmodified, so Cmd+R
// (reload) and similar chords still pass through. Never fires while the
// operator is typing in a field.
const isEditingTarget = (e: KeyboardEvent): boolean => isTextEntry(e.target as Element | null);
const onKeydown = (e: KeyboardEvent) => {
  if (!active.value || isEditingTarget(e)) return;
  const key = e.key.toLowerCase();
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (key === 'r') { e.preventDefault(); e.stopPropagation(); void playCurrent(); }
  else if (e.key === ']') { e.preventDefault(); e.stopPropagation(); void next(); }
  else if (e.key === '[') { e.preventDefault(); e.stopPropagation(); void prev(); }
  else if (key === 'q') { e.preventDefault(); e.stopPropagation(); void exit(); }
};

onMounted(() => window.addEventListener('keydown', onKeydown, { capture: true }));
onUnmounted(() => window.removeEventListener('keydown', onKeydown, { capture: true }));
</script>

<style scoped>
.level-check-bar {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
  min-height: 38px;
  padding: 4px var(--workspace-gutter);
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border-strong);
  box-shadow: inset 3px 0 0 var(--color-accent);
  flex: 0 0 auto;
}

.level-check-bar__lead {
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
  flex: 0 0 auto;
}

.level-check-bar__icon {
  color: var(--color-accent-text);
  font-size: 18px;
}

.level-check-bar__title {
  color: var(--color-text-primary);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.level-check-bar__progress {
  padding: 2px 5px;
  border: 1px solid var(--color-border);
  border-radius: var(--border-radius-sm);
  background: var(--color-control);
  color: var(--color-text-secondary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.level-check-bar__cue {
  display: flex;
  align-items: baseline;
  gap: var(--spacing-sm);
  min-width: 0;
  min-height: 28px;
  padding: 3px var(--spacing-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--border-radius-sm);
  background: var(--color-control);
  box-shadow: inset 2px 0 0 var(--color-border-strong);
  flex: 1 1 auto;
}

.level-check-bar__cue--live {
  border-color: color-mix(in srgb, var(--color-success) 56%, var(--color-border));
  box-shadow: inset 2px 0 0 var(--color-success);
}

.level-check-bar__cue-name {
  overflow: hidden;
  color: var(--color-text-primary);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.level-check-bar__cue--live .level-check-bar__cue-name {
  color: var(--color-success);
}

.level-check-bar__peak {
  color: var(--color-text-secondary);
  font-size: 11px;
  flex: 0 0 auto;
}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.level-check-bar__actions {
  display: flex;
  gap: var(--spacing-xs);
  flex: 0 0 auto;
}

.lc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 28px;
  border: 1px solid var(--color-border);
  border-radius: var(--border-radius-sm);
  background: var(--color-control);
  color: var(--color-text-secondary);
  cursor: pointer;
  transition:
    color var(--transition-fast),
    background-color var(--transition-fast),
    border-color var(--transition-fast);
}

.lc-btn:hover:not(:disabled) {
  border-color: var(--color-border-strong);
  background: var(--color-surface-hover);
  color: var(--color-text-primary);
}

.lc-btn:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 1px;
}

.lc-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.lc-btn--primary {
  border-color: var(--color-border-strong);
  color: var(--color-text-primary);
}

.lc-btn--exit:hover {
  color: var(--color-danger);
}
</style>
