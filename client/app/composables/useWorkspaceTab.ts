import { useState } from '#imports';

/** Navigation only: opening a workspace must not operate playback or output. */
export function useWorkspaceTab() {
  const workspaceTab = useState<'cues' | 'cards'>('main-workspace-tab', () => 'cues');
  function openCards() { workspaceTab.value = 'cards'; }
  return { workspaceTab, openCards };
}
