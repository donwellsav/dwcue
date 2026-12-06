# Cards handoff — 2026-11-30

> **Update (Dev61):** manual Play Next into a card is fixed and verified on the copied show. Root cause: `ProjectState::play_card_item` found no on-air media through `state_summary()` and therefore never stopped the playing video. It now reads engine cues directly. The `cards:play-cue` single-step activation is finished and used by `useStandaloneCard`, with duplicate requests for one cue sharing a single run. The sections below record the pre-fix state.

## Current user requirement

A playlist card is a real cue, with the same basic behavior as video:

1. **Play Next into the card activates its picture and starts its clock/timer.**
2. **Play Next out of the card stops that clock/timer and starts the following media cue.**
3. A video ending naturally with a card armed as Play Next must also start that card.
4. Assigned audio is a separate, independent subplayer in the card accordion. It is not a playlist cue, must not start other cues, must not change Play Next, and must not start automatically with the card.

The user is still reporting that manual Play Next into the card does not activate it and its clock. Do not describe the whole workflow as accepted merely because the natural-video-end path worked in one copied-show run.

## Repository and build state

- This note was written in a working copy then named `dwcue-2.8.2`, on branch `tech/2.8.2`. That folder no longer exists: the working copy is now the Git root of `donwellsav/dwcue`, and the older clones are under `.archive/`. Run `npm run repo:check` for the current folder, branch and version.
- Latest application-code commit: `474cc4e` — **Fix card handoff and add assigned audio player**.
- Latest build-record commit: `7d551ed` — **Record Dev59 review build**.
- Dev59 is built from `474cc4e` and revealed in Finder. Dev58 contains the same application implementation and was used for copied-show verification.
- Current uncommitted files are an **incomplete play-cue experiment**, not included in Dev59:
  - `client/electron/card-ipc.js`: adds a main-process `cards:play-cue` handler that applies the card, selects output and starts timers in one operation.
  - `client/electron/preload.js`: exposes `cardStudio.playCue`.
  - `client/app/types/card.ts`: adds the `playCue` bridge type.
- `client/app/composables/useStandaloneCard.ts` and `useManualPlaylistPlayback.ts` are unchanged, so the new `play-cue` handler is currently unused and unverified. Finish it or deliberately revert it; do not present it as complete.
- Untracked `.scratch/` contains review material, including a roughly 4.4 GB copied real show and a temporary CDP driver. `server/.cache/` is also untracked. Do not commit these directories or treat the temporary driver as a test suite.

## What was actually verified

Using a copied real show in the native app:

- The complete video was allowed to finish naturally without seeking. The armed Break timer became a playlist card, displayed on Video Output, and its countdown ran.
- Play Next then started the following media and stopped the card.
- Assigned-audio Play/Pause/Stop/Seek worked in the accordion while native `playing` stayed empty and Play Next stayed unchanged.

This evidence does **not** prove the user's current manual Play Next workflow is fixed. The latest user report takes priority: manual Play Next into the card still needs to be reproduced and repaired.

## Recommended next implementation

Finish the single-owner activation experiment instead of adding more independent fixes:

1. In `useStandaloneCard.showCard`, preserve `prepareCardForOutput` and the native `active_card` identity check, but replace the renderer's separate `apply` → `selectOutput` → per-timer calls with the new `window.cardStudio.playCue(card, origin, startTimers)` operation. Preserve false/error handling so a rejected activation cannot leave a false native cue.
2. In `useManualPlaylistPlayback.playNext` and `showPlaylistCard`, remove the duplicate direct-apply path. Native GO/`playItem` should own the transition, and the single `card_play` event path should perform activation once.
3. Keep `useAudioEngine` `card_play` as the single event entry into `showCard`; `card_stop` must continue calling `stopPlayback` and clearing timers. Reconnect uses `startTimers=false` and must not revive ended countdowns.
4. Check main-process output revision behavior: a concurrent stop must prevent timer startup, and failed output selection must clear the runtime rather than leave an active cue without output.
5. Run `npx --prefix client vue-tsc --noEmit -p client`, `node --check client/electron/card-ipc.js`, `node --check client/electron/preload.js`, and `cmake --build server/build --parallel 4` before packaging. These are prerequisites, not workflow acceptance.
6. Build one new numbered Dev copy only after this batch is coherent. In the copied real show, verify **manual Play Next into card and clock, then manual Play Next out to the following media**, then repeat the natural-video-end handoff. Do not rely on seek-shortened evidence or source-only claims.

## Important boundaries

- Do not remove cards or rebuild unrelated parts of the app.
- Do not reintroduce linked-audio auto-start or playlist advancement. Assigned audio is independent of the cue system.
- Do not modify the user's original show. Use the copied show for native review.
- Do not add or restore automated tests/test infrastructure; the user rejected that workflow.
- Avoid another long series of small builds and praise/status updates. Finish a coherent repair, verify it in the actual app, then report the result and remaining limits plainly.
- No release, installer, website publication or merging of other clones is authorized by this handoff.
