# Cards usability — researched workplan and todo list

Status: **implementation and native review in progress**. Dev58 includes the natural video-end card handoff, active-card API identity, playlist origin correction and independent Assigned audio subplayer. A copied real show verified the full unmodified video-to-card transition, running card timer/output, next-media stopping, and independent assigned-audio controls. Earlier Dev copies are retained but outdated. No phase is accepted as complete; source changes, packaged observations and remaining acceptance are tracked separately.
Prepared 2026-11-25 in the working copy then named `dwcue-2.8.2`, which is now the Git root of `donwellsav/dwcue`.

## 1. Goal and scope

Make Cards quick to understand and use: choose or create **any supported visual card**, edit it directly, and use it for a playlist, named group or individual audio file without requiring a timer, starter or saved preset. Preserve the powerful modular design model while removing inconsistent entry points and unnecessary operator steps.

Deliver one compact, aligned working surface with recognisable card thumbnails, contextual editing, predictable assignment/output actions and QuickPlay-like arranging/detaching. This plan follows the comparative research into H2R Graphics, vMix, QLab, ProPresenter, OBS and Ontime; implementation detail is grounded in the current source, not product marketing alone.

### Boundaries

- Work stays in this clone; preserve the original project and earlier numbered app copies.
- The original planning deliverable did not authorize implementation. The user's subsequent instruction to work through the plan authorizes the implementation below; it does not authorize physical-output activation, publication, CI or release. Keep packaging to the separately authorized meaningful review batch described in C8.
- Do not add, restore or run automated tests, test code, fixtures or test infrastructure. Acceptance below describes observable completion criteria, not a new automated checking project.
- Do not change audio transport, physical-output enablement, signal-format application, existing picture precedence, waveform/Locate behavior or unrelated Settings panels to achieve this goal.
- Preserve the shared operator theme: red live, green next, white words and yellow/black Stop All. Do not import another visual framework.
- Do not add cloud accounts, collaboration, a second graphics application, another inspector-tab hierarchy, an animation timeline or a renderer rewrite.

### Planning decisions recommended for approval

1. Keep independent assigned snapshots; library edits never silently propagate to other destinations or shows.
2. Keep editing, library saving, assignment, manual publishing and timer operation distinct in behavior, while simplifying their labels and placement.
3. Preserve automatic cards default-on and the existing cue/group/playlist selection rules. Selecting or editing is not publishing; an explicit assignment replacement may update the currently visible automatic picture.
4. Include built-in **visual** designs in the consistent chooser. AV-sync audio remains an explicitly operated diagnostic capability, never a side effect of selecting, previewing or assigning a card. This is a proposed product boundary, not an assertion that every existing diagnostic is already an assignable card.
5. Reuse the renderer, draft/history model, native clocks and installed Reka UI. Do not make adding Moveable a prerequisite for the main UX work.

## 2. Research findings that determine the implementation

Paths below are relative to this clone. Line references describe the planning snapshot and may move during implementation.

| Verified finding | Evidence | Consequence |
|---|---|---|
| Direct assignment of the current draft already exists, including fresh/imported/recalled designs. | `client/app/components/cards/CardAssignment.vue:1–99` | Reuse it; do not build another save-first assignment workflow. |
| Destination-side picture controls only choose saved presets; they do not create or edit the actual assigned copy. | `client/app/components/PictureChoice.vue:1–69`; call sites in `PropertiesPanel.vue:76,137` and `ProjectSettingsModal.vue:589` | Add destination-aware create/edit requests to the existing editor. |
| The main workspace opener is navigation-only. | `client/app/composables/useWorkspaceTab.ts:1–8` | Preserve that invariant; keep editing requests separate from playback/output operations. |
| Presets and assigned copies have different identities. Recall deliberately generates a new card ID; updating a preset uses its explicit existing key. | `client/electron/card-ipc.js:145–181`; `CardEditor.vue:189–199` | Never use preset recall to reopen an assigned copy, and never derive identity from display names. |
| The draft already has transactions, no-op suppression, bounded Undo, locking, nesting and alignment. | `client/app/utils/cardDraft.ts:1–110` | Extend the existing commands and history rather than introduce a second state/history layer. |
| Canvas manipulation is presently top-level drag plus one affine-aware resize handle. Perspective resizing intentionally stays numeric. | `CardScene.vue:7–10,41–120`; `utils/cardResize.ts:5–37` | Improve handles and selection deliberately; do not describe eight-handle or nested manipulation as already implemented. |
| The same mounted editor is Teleported on detach/dock. Observer and font ownership already account for the hosting document. | `CardsWorkspace.vue:1–85`; `CardScene.vue:125–171`; `InlineChoicePicker.vue:41–47` | Preserve the lifecycle, draft and history; menus, fonts and new interaction listeners must follow the actual owner document/window. |
| Manual timer commands and assigned clocks are separate. Assigned snapshots are readable, but the bridge exposes no assigned-clock operate command. | `types/card.ts:35–55`; `composables/useCardStudio.ts:1–40`; `electron/preload.js:3–29` | Moving the current timer buttons beside an assigned card would otherwise control the wrong clock. Runtime targeting needs explicit work. |
| Group/playlist clocks live in Electron and consume music-start edges; assignment during existing playback does not retroactively start them. | `electron/assigned-card-playback.mjs:1–55` | Keep clock ownership, handoff grace and start-edge behavior unchanged during the UX work. |
| Built-in patterns are not modular documents; their wrapper includes repeated DOM IDs, observers, intervals and a diagnostic slot. | `electron/test-card-config.mjs:2–51`; `components/testcards/KardsTestCard.vue:1–150`; `VideoOutputView.vue:12–48` | A unified dropdown alone is not full unification. Reusing the entire wrapper for many thumbnails would be unsafe and wasteful. |
| The portable document is strict version 1 with seven accepted module kinds and a fixed media MIME allowlist. | `electron/card-document.mjs:1–8,69–105`; `types/card.ts:1–31` | Do not silently store unsupported pattern properties or raw SVG assets and assume they survive save/export. |
| The card grid is currently names/icons, and preset listing returns metadata only. | `CardEditor.vue:28–30`; `card-ipc.js:159–173` | Thumbnails need a deliberate passive loading/rendering path, not one running player per tile. |

The save and project synchronization paths already contain session/identity checks (`useProject.ts:256–268,1137–1205`). Generic server persistence appears suitable for carrying card JSON, but complete archive/save/reload round-trip behavior has not been demonstrated by this research. No C++ engine changes are assumed necessary; change that only if concrete persistence evidence requires it.

## 3. Intended operator experience

### Starting from the destination

`Playlist / group / audio file → Card → choose existing or New → edit → Use for this destination`

The editor remembers the destination by stable identity. **Edit assigned card** loads that actual snapshot. It does not reopen a similarly named preset. Unsaved draft replacement still uses the existing protection. Canceling does not clear the previous assignment.

### Starting from Cards

`Choose / create / import → edit → Use for [destination]`

Saving to the reusable library remains optional. Opening Cards or selecting a library tile does not Apply, Show, enable output or start time.

### Operating

Card tiles show a thumbnail, readable name and concise state. Selection/edit state and live state are different. Show/Update/Return actions identify what they affect. Runtime timer controls name their scope and source; a draft-only timer is not mislabeled as live.

Do not merge all internal states into one ambiguous Save button. An operator should not have to learn those states simply to assign a card, either.

## 4. Ordered implementation backlog

Unchecked items are **not accepted as complete**. Some have partial source implementations, recorded below; their observable completion criteria still apply. Tasks are sized around cohesive changes; avoid repeatedly building packages after individual CSS edits.

### C1 — Destination-aware editing and shared assignment writes

Depends on: existing project/session identity and assignment paths.

- [ ] Define a small edit-context record containing project identity, destination kind/UUID, assigned-document identity and origin (assigned copy, library or new draft). Use one editor; do not retain callbacks or mutable item references as durable context.
- [ ] Add New/Edit assigned actions to `PictureChoice.vue` and wire group, individual audio-file and playlist call sites to the same editor request.
- [ ] Extract only the duplicated card preflight/guarded assignment behavior needed by both entry points into a shared assignment composable. Reuse existing project mutations and save queuing.
- [ ] Capture the destination and exact document at the explicit commit; recheck project/session/URL, hydration, target existence/type and intervening assignment changes after awaits. Never redirect an old edit to the newly selected row.
- [ ] Keep optional preset saving and preset-origin keys separate from assigned-copy editing. Preserve image/card replacement and removal behavior and Auto-save-off feedback.

Primary files: `PictureChoice.vue`, `PropertiesPanel.vue`, `ProjectSettingsModal.vue`, `cards/CardEditor.vue`, `cards/CardAssignment.vue`, `useWorkspaceTab.ts`, `useProject.ts`. Proposed small helpers: an edit-request coordinator and shared assignment writer, only if needed to avoid duplication.

Done when: a new unsaved text/image/clock/mixed card can be created and assigned from each destination; Edit reopens its real assigned copy; changing shows, removing the target or replacing the assignment while an operation waits cannot write to the wrong place. Saving a library copy remains optional and does not alter other assignments.

### C2 — A consistent visual-card catalog, with real built-in compatibility

Depends on: C1's edit/assignment contract.

- [ ] Present starters, saved cards and built-in visual designs through one catalog UI using stable IDs and explicit capabilities. Do not use display names as selectors.
- [ ] Reuse ordinary modular starters where their output faithfully matches the design. Do not flatten animated patterns to still images or claim visually similar replacements are equivalent diagnostics.
- [ ] For patterns that cannot be represented faithfully by existing parts, add a narrowly defined, data-only pattern-part representation and shared visual renderer. Plan a versioned extension: continue reading v1, serialize the newer version only when needed, preserve all existing v1 cards, and report unsupported versions clearly. Inspect all readers/export paths before changing the contract.
- [ ] Adapt the existing built-in visual components rather than rewrite every pattern. Remove duplicate wrapper IDs and separate rendering from intervals, network information, display-specific details and diagnostic slots. Feed preview time/size explicitly; preserve intentional motion on actual output.
- [ ] Keep legacy built-in settings/output behavior readable and usable while bridging it into the catalog. No destructive migration of old shows or preset files.
- [ ] Keep AV-sync playback behind the explicit diagnostic action and existing native shutdown/selection ordering. Do not call the diagnostic path to produce a thumbnail or an assigned visual background.

Primary files: `CardsWorkspace.vue`, `TestCardControls.vue`, `testcards/KardsTestCard.vue` and its visual children, `cardPresets.ts`, `CardModuleView.vue`, `types/card.ts`, `electron/card-document.mjs`/declarations, `cardRendering.ts`, `cardFonts.ts`, `VideoOutputView.vue`. Existing diagnostic playback files change only if the visual/diagnostic separation requires it, not as a transport redesign.

Done when: supported visual built-ins and user designs can be selected and used through the same destination flow; save/import/export retains their appearance and options; old v1 cards still open. A unified picker is not called complete while some visual cards still require the separate Show built-in path. Diagnostic audio never starts through selection or assignment.

Risk: medium/high, because this touches a portable format. Keep it a distinct increment, not a hidden side effect of layout work. The strict representation proposed here is an implementation recommendation requiring plan approval, not an existing format capability.

### C3 — Recognisable, passive card thumbnails and compact arrangement

Depends on: C1; extend to built-ins after C2.

- [ ] Replace generic card icons with passive thumbnails using shared artwork-rendering logic, fixed preview time and preview-only timer values.
- [ ] Load only visible/nearby card data, bound the cache and invalidate after explicit library changes. Listing already reads files, so do not add another whole-library decode on every render.
- [ ] Do not mount a running `CardScene`/diagnostic player for every tile. Preview video without autoplay/audio and avoid one interval or media decoder per offscreen tile. Rebind visibility observation after adoption into a detached document.
- [ ] Preserve current drag ordering and Alt-arrow rearrangement; use stable keys so thumbnail completion cannot change order or selection.
- [ ] Keep selection, unavailable-card feedback, names and live indicators aligned. Make Edit versus Show deliberate and keyboard-accessible. Long names remain discoverable.

Primary files: `CardEditor.vue` or a small extracted catalog/tile component, `useCardOrder.ts`, `CardModuleView.vue`, `cardFonts.ts`, `card-ipc.js` only if a bounded read-only preview-data API is genuinely required. Do not change preset identity merely to fetch preview data.

Done when: cards are visually recognisable, rearrangement does not operate output, invalid cards retain clear feedback, and a large library does not start background clocks, diagnostic activity or continuous offscreen rendering.

### C4 — One coherent design surface using the existing UI foundation

Depends on: C1's action contract. Can proceed independently of C2 format work.

- [ ] Arrange catalog, parts, canvas, selected-part tools, assignment and output status on one compact grid. The canvas remains the largest artwork area. Avoid full-width stacks and unrelated full-height columns.
- [ ] Use the existing theme tokens, `Btn`, owner-document-aware `InlineChoicePicker` and installed Reka primitives consistently. Scope changes to Cards and its entry points; no global control rewrite.
- [ ] Put content first, with typography/media fit, geometry and transforms in aligned selected-part tiles. Preserve styled text, outlines/shadows, arc/perspective, timer bands, time-zone controls, parts reuse and portable media/font behavior.
- [ ] Keep parts available during selection and remove repeated explanatory prose/duplicate controls. Do not replace them with another inspector tab or tools selector.
- [ ] Make layout respond to the actual workspace container, including height constraints, rather than only the outer viewport. Preserve usable labels, focus targets and control size instead of shrinking everything to claim it fits.

Design targets: normal docked laptop layout, the current 1200×800 detached window, and a 1024×720 compact review. Use actual available content dimensions, not outer-window dimensions alone. At supported normal sizes, common editing/assignment/timer controls remain visible without scrolling the whole workspace. Long collections, lengthy text and genuinely undersized windows may have bounded local overflow, never clipped/unreachable controls. This is an acceptance target, not a claim that a layout has already been measured.

Done when: common text, image, clock and timer work is visible on the same surface at the target sizes, baseline/spacing is consistent, keyboard focus is visible and menus stay in the correct window. Artwork is not cropped just to make the form fit.

### C5 — Familiar selection, resize, alignment and keyboard interaction

Depends on: C4 layout and existing `CardDraft` transactions.

- [ ] Replace the single generic Move/resize affordance with a clear selection box and familiar edge/corner handles for supported affine geometry; preserve existing coordinate limits.
- [ ] Add proportional resizing, discoverable centering/alignment and canvas/peer guides without introducing a new mode or permanently displayed setup panel. Reuse existing alignment/nudge commands.
- [ ] Define group-versus-child selection explicitly. Never turn a child drag into an unintended group move. Map editable child geometry through its ancestor transforms before enabling direct child manipulation; keep locked ancestors protected.
- [ ] Keep gesture previews local and commit once per completed gesture. Escape, lost capture, pointer cancel, document/selection change, resize and detach cancel safely; a no-op does not consume Undo.
- [ ] Scope arrow-key nudging to canvas/part selection, excluding form editing, menus and transport shortcuts. Preserve numeric controls for precise editing and projective/perspective geometry that does not have a valid affine inverse.

Primary files: `CardScene.vue`, `CardModuleView.vue`, `cardResize.ts`, `cardGeometry.ts`, `cardDraft.ts`, `CardEditor.vue`.

Library decision: **default to extending the working interaction layer**. Moveable's Vue 3 package exists and offers handles/snapping, but it is not validated against our nested transforms and cross-document Teleport. If implementing the richer handles proves materially simpler with it, evaluate one bounded integration during that increment, including cancellation, Undo and owner-window behavior; otherwise keep the existing layer. Do not stall C1–C4 on this optional dependency or replace the renderer with Konva/tldraw.

Done when: direct manipulation follows the pointer at different canvas scales, one gesture gives one Undo, locks and nested selection behave predictably, and rotated/scaled/skewed existing artwork still renders correctly. Unsupported projective handles must not lie about what they resize.

### C6 — Runtime-specific operating controls and clearer publishing

Depends on: C1 destination identity; C3/C4 placement. Preserve native timer ownership.

- [ ] Identify whether controls target the manually applied card or an active group/playlist assignment. Display scope and timer-source names; never infer the runtime from the selected tile alone.
- [ ] Preserve explicit Apply/Update, Show and Return-to-cue semantics with clearer placement and naming. Do not silently combine them during refactoring. A future one-action Show-current-design shortcut would be a separate deliberate command, not the behavior of tile selection or assignment.
- [ ] Reuse manual timer commands. To operate active assigned clocks locally, add one narrowly scoped assigned-timer IPC operation through the existing trusted control-window boundary. Validate action/adjustment and expected session, scope, card ID and run identity before operating an existing runtime. Expose a run token so a delayed command cannot affect a later music run using the same card.
- [ ] Preserve music-start edges, handoff grace, native wall-clock behavior, fixed-deadline pause restrictions and Reset semantics. Selecting a card does not create/start a clock; assigning during music does not retroactively start it. A deliberate control targets an available native runtime, not a draft preview.
- [ ] Retain every literal ±30-second / 1 / 5 / 10-minute adjustment in compact local controls, and hide timer space for cards without timers. Reject stale/unavailable runtime commands visibly rather than falling back to the manual clock.

Primary files: `CardEditor.vue` and small operation controls if extracted, `useCardStudio.ts`, `types/card.ts`, `electron/preload.js`, `card-ipc.js`, `assigned-card-playback.mjs`; `card-runtime.mjs`/`card-timer.mjs` only where existing operations need reuse. No audio-engine redesign.

Done when: controls clearly operate the named runtime, editing/publishing does not unexpectedly reset time, group song changes or output reopen do not restart clocks, and a stale command cannot operate a replacement card or later run. Source definitions, not running state, remain what is saved/exported.

### C7 — Native fonts, detached lifecycle and truthful failure handling

Runs alongside C1–C6; do not defer every independent improvement behind a single native review.

- [ ] Resolve the previously reported native font problem from an observed packaged-app failure if it remains present. Do not assume the earlier browser/source corrections established a native fix.
- [ ] Preserve font loading only for faces actually drawn, clear asset/font diagnostics and retry, bundled-font identities and local-font portability warnings. Do not silently substitute a font or bypass render preflight.
- [ ] Register faces and menus in the hosting document. Rebind observers and interaction listeners after dock/detach; close/dock must retain draft, selection, unsaved state and Undo, with no second editor or stale listeners.
- [ ] Preserve parent recovery/decision blocking, theme sync and explicit output safety in the detached window. Native review uses only an authorized isolated profile/practice show, never the operator's original show or physical outputs without permission.

Primary files: `CardsWorkspace.vue`, `CardScene.vue`, `CardModuleView.vue`, `cardFonts.ts`, `InlineChoicePicker.vue` if a concrete issue is found, and the native asset-loading configuration only if failure evidence points there.

Done when: native fonts and artwork are correct in both windows, usable resize/dock/close sequences retain state, and missing assets/fonts produce specific recoverable feedback without interrupting audio. A browser screenshot alone does not close native-only criteria.

### C8 — Compatibility, documentation and a meaningful review build

Depends on: coherent completed increments; packaging remains subject to existing authority.

- [ ] Review actual show save/reload and export/import behavior for independent assignments, media/fonts, newer pattern documents and old v1 cards. Preserve originals; no destructive migration.
- [ ] Demonstrate the promised workflows in the real UI: playlist, nested group and individual audio-file assignment; current assigned-copy editing; static/image/clock/timer/mixed designs; automatic setting on/off; explicit manual override/return; docked/detached fit. Observe rather than infer output precedence and persistence.
- [ ] Use source review and existing non-test type/build diagnostics as appropriate during approved implementation. Do not add or run automated tests or create test infrastructure to satisfy this plan.
- [ ] Update the current operator-facing Cards contract/changelog with actual behavior and known limits; remove superseded guidance only when its replacement is implemented. Record what was observed versus source-only.
- [ ] Once a useful batch is ready and packaging is authorized, produce one next numbered **full release-equivalent** isolated review copy, Dev only in its title. Preserve older bundles and the legacy storage contract; do not change production user-data paths as a branding cleanup. No CI, release tag, push, website update or publication is implied.

Done when: the work meets the user workflows and fit requirements, portability/backward compatibility are demonstrated, remaining limits are explicit, and the review copy represents meaningful changes rather than another rebuild of the same UX. Packaging success is not operator acceptance.

## 5. Dependency order and parallel work

```text
C1 destination/editor context ── C2 real visual-card unification ──┐
             ├──────────────── C3 passive card grid ────────────┤
             ├──────────────── C4 one-surface layout ─ C5 tools ┤
             └──────────────── C6 scoped operating controls ────┤
C7 fonts/detach reliability runs alongside these ────────────────┤
                                                               C8 completion/review copy
```

C2 and C6 contain the highest compatibility/state risk; keep their changes reviewable and isolated from cosmetic edits. C3/C4 need not wait for the full built-in-format increment. Native-only unresolved observations must not be misreported as fixed or used to stop all unrelated ready work.

## 6. Research references and library conclusions

### Product patterns

- [H2R Build editor](https://h2r.graphics/docs/graphics/build/) and [rundown controls](https://h2r.graphics/docs/control/rundown/): modular visual construction and controls attached to the graphic. Borrow behavior, not its full-width row layout or animation timeline.
- [vMix title editor](https://docs.vmix.com/help27/Title.html) and [GT Designer integration](https://www.vmix.com/help29/GTTitleDesigner.html): fast content updates without reconstructing layouts; preserve deliberate publication instead of default live typing.
- [QLab cue carts](https://qlab.app/docs/v5/fundamentals/cue-carts/): grid-based nonsequential operation and separate windows; keep our QuickPlay terminology and avoid the inspector-tab model.
- [ProPresenter Themes](https://support.renewedvision.com/hc/en-us/articles/11910559859603-Themes-in-ProPresenter) and [countdown setup](https://support.renewedvision.com/hc/en-us/articles/360050786794-How-to-Create-a-Countdown-for-an-Audience-Screen): reusable layouts, but avoid making timer/message/token/action chains prerequisites.
- [OBS overview](https://obsproject.com/kb/obs-studio-overview): familiar source manipulation and explicit preparation versus live output.
- [Ontime custom views](https://docs.getontime.no/features/custom-views/): timing authority separate from display appearance. Do not import custom-view programming into the operator workflow.

### Implementation-specific research

- [Reka Select](https://reka-ui.com/docs/components/select): managed focus, keyboard navigation, collision/available-size variables and explicit portal composition. The project already wraps it with owner-document targeting and preservation of caller values; reuse that wrapper.
- [Moveable API](https://daybrush.com/moveable/release/latest/doc/Moveable.html): target geometry, edge controls, updateRect, stopDrag and destroy are relevant, but do not establish cross-document or nested-transform correctness here.
- [Vue 3 Moveable package source](https://github.com/daybrush/moveable/blob/master/packages/vue3-moveable/package.json): repository snapshot identifies `vue3-moveable` 0.28.0, MIT, depending on `moveable ~0.53.0`. This is inspected source metadata, not an installed or integration-verified choice.
- [MDN container queries](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries): respond to the actual panel's dimensions. Do not confuse container size with the app window size.
- [MDN Intersection Observer](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API): visible-item loading without repeated synchronous geometry scans. Use the correct document/root and clean it up after Teleport.
- [Vue Konva](https://konvajs.org/docs/vue/index.html) is a canvas approach, not a drop-in improvement to our existing DOM/SVG renderer. [tldraw production licensing](https://tldraw.dev/community/license) requires a suitable license/key. Neither migration is recommended for this goal.

## 7. What is complete now, and what is not

Complete: comparative online research; focused current-source investigation; independent read-only reviews of assignment/persistence and editor/detach paths; concrete change map, dependencies, design decisions, risks, acceptance criteria and ordered todos.

Implementation progress: C1 has destination-aware create/edit and shared assignment writes in source; C2 now has a combined catalog, pattern representation and shared artwork rendering in source; C3–C5 have partial thumbnail, layout and canvas changes; C6 has assigned-clock targeting and controls in source. C2's native appearance/portable compatibility acceptance and C7's native fonts/detach acceptance remain open. Do not equate these partial changes with the phase completion criteria.

C1/C2 catalog follow-up: starters use stable IDs rather than display-name selectors. Starters, supported visual built-ins and saved cards share the existing passive thumbnail grid and ordering preference, including drag and Alt-arrow movement. Choosing one prepares a draft, never selects output. Starting a blank/starter/visual design, editing an applied/built-in copy, or opening/importing a card retains the current destination; unsaved replacement confirmation and stale-picture checks remain. Pending import/recall captures its destination and draft-request generation so a later draft request or target choice supersedes it rather than being overwritten.

C1 destination/save follow-up: the assignment picker synchronously cancels older loads and pending replacement prompts on target or show changes, even with no assigned-copy origin. After an assignment commits, a later save failure retains the editor's updated baseline only if it still refers to that unchanged destination/picture; the save error remains visible. These are source corrections, not observed native lifecycle acceptance.

C2/C3 image follow-up: explicit Assign and Apply now decode visible image parts, active pattern masks and active brand logos before changing the assigned/manual picture. Hidden groups/parts, disabled masks and unused logos are ignored. Decoding is sequential, shared sources reuse a result within that action only, and existing destination/draft guards still run after asynchronous work. A failed image names its part; no background checker or video preflight player was added. Failed Apply preflight uses the existing action alert, not the preview's persistent diagnostics; Apply remains retryable and every retry repeats preflight. Actual preview errors still block publishing until resolved. Thumbnails capture actual image-load failures and show Preview unavailable; video parts use a static marker, including inside nested groups, rather than instantiate video players. Editor previews and live playback keep their existing video branch. These are source changes; decoder failure/replacement, native presentation and detached behavior still require observation. Non-test client typecheck, tracked whitespace checks and whitespace inspection of the changed/untracked source and documentation passed after the code changes (job `e3fc1be7-067e-4383-b85d-877b245f466f`). No tests, packaged build, physical-output operation or original-show writes.

C2 logo follow-up: the brand artwork now reads the same custom logo accepted by its controls and portable configuration, falling back to the existing app icon only when no custom image is set. This fixes a hard-coded renderer source shared by legacy built-ins and designer patterns; native appearance still needs observation.

C2 portable-artwork source increment: narrowly validated pattern parts reuse the existing visual components without embedding native output/audio state. The reader accepts v1/v2; plain modular documents remain v1, and documents containing patterns require v2, including fragment insertion/export. Older copies cannot read v2 pattern cards. The legacy built-in route is retained, with an explicit editable-copy bridge for visual cards only; AV Sync stays diagnostic. Passive artwork receives time/size explicitly, suppresses clocks/motion/particle playback, and avoids the native window-drag region. SVG resources and radio groups are instance-scoped; the brand artwork's missing corner-radar resource is now defined. Existing file readers, serializers, fragment helpers and assignment preflight were inspected, not demonstrated in a native round trip. Native motion, portable images, fonts and detached rendering remain unaccepted.

Verification after the catalog-order and drag-region edits: isolated client typecheck, syntax checks for `card-document.mjs`/`card-pattern.mjs`, tracked whitespace checks, and whitespace inspection of 17 new Cards source files passed (shell job `7c1e1517-a0f5-437a-b6fd-309f108a48c3`). These are non-test source checks, not visual or operator acceptance. No tests, new packaged copy, playback/physical-output operation, original-show write or publication.

C1 persistence follow-up: picture replacement now compares the expected card/image pair under the native document lock and a required project-session lock. The client tags acknowledgements, accepts an early acknowledgement only while its original destination/picture is unchanged, and keeps later acknowledgements from overwriting newer edits. Unrelated settings/item writes omit an unchanged picture pair. Replacing an invalid old card value remains possible; a new value must be a card object or null, with no simultaneous card and still image. This does not change audio properties or transport. Client assignment/baseline/acknowledgement comparisons now ignore nested object-property order while preserving array order and values; the native JSON writer's key sorting must not make an unchanged card appear replaced. This is a source correction, not an observed native race acceptance.

C7 selector-owner follow-up: the installed Reka SelectContentImpl attaches its pointer-move/up handlers to the original global document. Cards now provides its reactive DOM owner to descendants; InlineChoicePicker retains Reka when docked and uses a themed native selector when detached. Both routes preserve the same internal option/value mapping and disabled choices. Changing owner closes open menus, not the editor; draft/history stay mounted. This addresses a source-evidenced cross-window input path, not demonstrated native focus/menu acceptance or the still-unresolved reported font failure.

C6 clock-identity follow-up: manual timer commands include the expected card and timer-run identity; controls retain an unavailable selection rather than silently targeting a replacement clock. A module-wide, non-repeating sequence identifies fresh timer runs in memory, without requiring the secure-context-only browser `crypto.randomUUID` API. Reset, adjustment and same-mode Apply retain the existing clock identity; a replaced/recreated source receives a new identity. These runtime IDs are not portable document fields. Native operating behavior remains unaccepted.

Permitted non-test checks: client typecheck, relevant Electron syntax checks and tracked whitespace checks passed. The modified native engine compiled and linked locally; the compiler reported existing unused helper/capture warnings. These checks establish neither the assignment race behavior nor designer usability in the native app. No automated tests were added, restored or run. No packaged review copy, physical-output operation, original-show change or publication was performed in this increment. Native workflow/render fit, reported font failure resolution and archive/save round trips remain open.

### Dev18 native layout observations and subsequent source follow-up

The separately authorized Dev18 full macOS copy opened its bundled engine and a workspace-local empty show for layout review. This is not a copied real show or acceptance of show-dependent behavior. The standalone Cards surface and the 1200×800 detached window rendered a speaker timer without a visible font error. The catalog and built-in controls crowded Parts, and lower inspector properties required scrolling. These observations leave C4/C7 open; they are not usability acceptance or resolution of all reported font failures.

The subsequent C4 source change consolidates existing new/saved/file insertion choices in **+ Part**, relocates selected-part save/export beside the other part actions and removes the duplicate reuse form. The rail reserves bounded catalog/built-in areas, keeps add/part actions outside the scrolling layer collection and retains overflow for genuinely small windows. Exact position/size fields now precede alignment/nudging; style-copy prose is a tooltip and weight shares the numeric-style grid. Compact spacing responds to editor height. No design capability, assignment, Apply or operating command was removed or merged.

The C7 source follow-up copies the owner's root inline styling, direction and language into the detached document and observes changes on both `<html>` and `#app`. The show's accent is set on `<html>`; copying only `#app` caused the observed detached blue-to-purple fallback. Dock/close retains the existing observer cleanup and editor lifecycle.

These changes are not bundled in Dev18. Before accepting them, observe common text/image/clock/timer work at the existing C4 size targets; verify repeated **+ Part** choices, saved/file insertion, selected-part save/export, long/empty collections, precise geometry and small-window reachability without hidden tools. Verify initial and changed accents, direction, theme and zoom across detach/dock/close while preserving draft/history and explicit output safety. Non-test source checks do not establish these outcomes; native font failure resolution and portable save/reload/export remain open.

### Current integration status — Dev43 and gallery follow-up

**Recovery point:** `f6af3c0 Complete Cards playlist workflows and shared card services` commits the current Cards batch before streamlined integration. This includes destination/gallery assignment, independent playlist cards and QuickPlay operation, compact one-at-a-time playlist accordions, ON buttons with timer/clock readouts, manual Play Next and keyboard/MIDI support, video-priority behavior, optional timer-expiry advance, guarded output preflight, native playback-origin tracking and shared built-in card state. These are source implementations, not blanket native acceptance.

**Dev43:** a full local macOS review application was produced and opened with normal settings. The initial workspace and Settings rendered with readable English, and the card gallery was visually observed. No physical output was activated. The complete Pre-show workflow, mixed playlist operation, detached QuickPlay, assignment picker, output precedence, font behavior and save/reload still require native review; packaging does not close those items.

**Recovered streamlined work:** Dev43 also contains lazy locale loading with request sharing/retry/revision fencing and immediate English fallback, plus the combined readiness/Level Check/Video Check workspace with one Settings entry. Deferred import-tool setup was already present in 2.8.2 and was not changed. The experimental packaging and test scaffolding from the old streamlined clone were not imported.

**Current source-only gallery follow-up:** the supplied Name, LED Wall, Bars · SDI, Chroma green and Chroma blue entries are excluded from the shared premade catalog without deleting user cards or removing underlying starter/pattern support. Both chroma colors remain background options rather than standalone cards. Playlist quick edit now offers Midnight, Black, White, Slate, Chroma green and Chroma blue one-click background swatches alongside the custom color picker. These changes pass the non-test client typecheck and are not in Dev43 or a newer package.

**Regression correction:** duplicated cards receive independent runtime IDs, false identity aborts stop the cue instead of counting as success, reconnect no longer restarts ended timers, and native identity/origin reads are synchronized. Native/type checks pass.

**Playback ordering follow-up:** stale stopped events and snapshots no longer remove restarted cues, snapshot groups recompute consistently, jump-to-card uses normal activation, linked replacement arming is preserved, and late apply/output selection is cleaned up. Native/type checks pass.

**Native identity guard:** output preparation, apply, selection and timer starts now verify the native active-card identity at await boundaries instead of depending on renderer event timing. This prevents both blocked valid activation and stale playback after a transition. Type checks pass.

**Ownership/race correction:** readiness failures retain the current card, while valid next plays stop it. Linked-group video children retain ownership, GO waits for Up Next acknowledgement, native card/link state is mutex-protected, and late apply cannot resurrect playback after a transition. Native/type checks pass.

**Stale-link correction:** a saved linked audio/group UUID that is missing or fails to start now falls back to independent card playback with a warning instead of rejecting the cue. The saved show's stale link was identified as a concrete Play Next failure. Native C++ and client checks pass.

**Reliability audit follow-up:** non-card play attempts stop the outgoing card even when preparation fails, preserving linked-media ownership. A renderer without the native bridge cannot stop another client's card after a local output error, and reconnect snapshots retain card trigger order for stale-video protection. Native/type checks pass; full native acceptance remains required.

**Group-boundary correction:** Play Next now climbs out of groups when a card is the last child, advancing to the next media item after the group instead of getting stuck. The renderer fallback uses the same traversal; nested-group successor verification and native C++ compilation pass.

**Video-end visibility correction:** manual cards now appear when their cue starts even while the previous video's final frame is held. Only actively playing video suppresses the manual card; completed-video hold no longer hides the card or stops its timer.

**Activation reliability correction:** after native GO accepts a card, Play Next explicitly applies its runtime and starts timers while automatic transitions retain the event path. Late renderer events cannot leave an armed cue without picture/timer output. Failed output preflight stops the false cue. Type checks pass; full native acceptance remains required.

**Card exit correction:** manual Play Next advances away from cards even with auto-cue-without-end-behavior disabled. `card_stop` and Return now clear the card runtime and its timers instead of only deselecting output. Native/type checks pass; user QC remains required.

**Native GO/video handoff correction:** playlist-card Play Next uses native GO like other media; reaching the card activates it and starts its timers. Starting video explicitly stops active cards/timers so they cannot run behind video. Typecheck/native compilation pass; user QC remains required.

**Transport consistency follow-up:** the separate playlist-card ON button is removed. Cards remain independent media and use the same Play Next/Enter/Space transport; linked media, timers, editing and assignments are unchanged.

**Linked-media follow-up:** playlist-card accordions now offer an audio/group link that starts with ON/Play Next as one combined cue. Next media/Return/Stop All stop both, group cycles are rejected, and deleting either participant clears the cue. Optional linked-media-end advance is off by default; hold leaves the card on output and arms Up Next. QuickPlay copies remain exclusive. Native C++ and client typechecks pass; native acceptance remains open.

**Shift-add follow-up:** Shift-clicking Add/Import or holding Shift while choosing a gallery card inserts after the current Up Next item as its sibling, including nested groups. Cards, groups, media imports, QuickPlay and OS drops share the insertion helper; batches preserve file order. Normal additions append and existing reorder behavior is unchanged. Non-test typecheck passes.

**Generic time tools follow-up:** direct creation now offers countdown timer, stopwatch, countdown to time, timer bar/ring, 12/24-hour clocks and analog clock. These describe behavior only; named presets such as Break timer remain ordinary editable compositions. Playlist accordions add timer/clock setup and guarded live Start/Pause/Reset, Set and ±30-second/1/5/10-minute controls. Non-test typecheck passes; native usability remains open.

**Active-cue follow-up:** playlist cards now become active cues when played, and card playback is exclusive: starting a playlist or QuickPlay card stops other media instead of overlaying audio; starting other media stops the card. The next media start, Return to cue picture, Stop All, project reset, or deleting the card/group stops the card and restores ordinary routing. Native card play/stop events drive guarded output; failed preflight cannot leave a false active cue, and a stop cannot hide an unrelated QuickPlay card. Non-test client typecheck and native compilation pass; native acceptance of the full mixed-playlist sequence remains open.

**Next acceptance priorities:** review the combined Pre-show panel visually; exercise standalone ON/replay and mixed audio/card Play Next with no automatic advance by default; verify video precedence, detached QuickPlay origin behavior and timer-expiry opt-in; check standby/audio/group picker layout, save/reload, font diagnostics and dock/detach behavior. Batch any observed fixes before another meaningful numbered review build. Publishing, version changes, CI and website work remain separate.
