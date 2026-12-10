# DonWells Cue changelog

This file records changes relative to the previous release. Keep unreleased work separate from released versions; do not count inherited features as new work. Update the relevant section as changes land. A successful build or automated check does not establish live-show readiness.

## Unreleased — 2.8.21 (since v2.8.10)

Baseline: `v2.8.10`. Versions 2.8.11 to 2.8.20 were internal test builds. Version 2.8.21 advances the build version without rebuilding 2.8.20, and updates release metadata, the website and manual. Commits `c4af964` and `816f763` on `feat/card-update-on-output`.

- **Preview button stops preview.** Pressing a playlist row's preview button again stops the preview instead of starting it over, including a press while it is still starting. Cause: after a show was opened, the app ignored the engine's preview replies, so it never knew a preview was playing. While previewing, the button shows the yellow-and-black Stop look. Normal playback is unchanged.
- **One background per card.** Each card has a Background colour (matte) that fills the whole card behind every part, so the screen edges are visible while editing, and the same colour shows on Video Output. It is chosen with the shared colour control (presets, picker, fine tuning, hex) on the Cards page and in the card's Properties panel. Starter cards use it instead of a locked "Background" part. An existing card's plain full-card "Background" shape at the bottom becomes the background colour when the card is loaded; other shapes named Background are left as parts. Stored as an optional `background`; missing means black.
- **Cards page layout.** Canvas settings wrap so Background is always visible. Wide windows show parts, canvas and a full-height column for the selected part's settings, with the card library along the bottom. Closed panels give their space back; narrow windows scroll instead of squeezing.
- **Parts palette.** Grouped buttons with icons replace the "+ Part" pull-down. New parts: Title + subtitle, Lower third, Badge, Box, Rounded box, Circle, Box outline, Circle outline, Line and Vertical line, plus Clock 12 h / 24 h buttons. They are built from existing part types, so output needs nothing new.
- **Solid / Outline** switch for shapes.
- **Built-in cards view.** A Design | Built-in cards switch gives built-in cards their own view: a grouped card list, a large live preview with Show on output and Edit a copy in designer, and that card's settings in one column.
- **Cards page button** in a card's Properties pane opens that card in the designer for editing.
- Checked locally: engine build, client typecheck and build, recovery suite 254/254 JavaScript and 14/14 native, repository-safety 9/9, new-part and one-background checks, and screenshots of a test copy at 960 to 1440 wide. Not checked: Windows, a physical audience display, or the Grid built-in card's thin lines in the small preview (grid lines were missing in the preview; the cause and physical output remain unverified).

The 2.8.4, 2.8.5 and 2.8.10 releases are described in `docs/release-notes/` and their GitHub releases, not in this file.

## 2.8.2 — 2026-12-01

Baseline: `v2.8.1`, commit `076cb0e1675f60ee30c01abe2338ed25e05ed20d`.

- Exclude the supplied **Name**, **LED Wall**, **Bars · SDI**, **Chroma green** and **Chroma blue** entries from the shared premade catalog without deleting user cards or underlying starter/pattern support. Chroma green and Chroma blue remain background options rather than independent cards. Add one-click Midnight, Black, White, Slate, Chroma green and Chroma blue background swatches to playlist quick editing, while retaining the custom color picker.

### Current review copy — Dev92: all 12 card panel ideas

Batch 3:
- **Background image / slideshow** in Look: *Choose…* adds a full-card background image (fit: cover) above the background colour; *Add* adds more images; ✕ removes them and their image data. With 2 or more images, **Slideshow** cycles them every 5/10/20/30 s on output and in the preview. They are stored as normal image parts named "Background image" plus an optional `slideshowSeconds`, so the designer can still edit them.
- **Live preview**: the panel preview now draws the card the same way Video Output does. It shows the slideshow, and the moving clock and warning colours while the card is on air.
- **Fade in / out** in Playback: *Cut* (default), 0.5 s, 1 s or 2 s. The card fades in and out on Video Output when it goes on or off air or changes. Stored as an optional `fadeSeconds`; older cards cut as before.
- *At zero* labels shortened to Stop / Overtime / Flash so they fit.
- Verified in Dev91 on the copied show: with two test images and a 5 s slideshow, the panel preview switched from the red image to the blue one; Fade 1s and Slideshow 5s were selected and saved; no card errors. Not seen: the fade itself on Video Output, which is off in the test copy. The image chooser (a macOS file dialog) wasn't driven; the test images were put into the copied show's card file directly.

### Batch 2 of the card panel ideas (Dev90)

- **At zero** choice in Timer setup: *Stop at 0:00*, *Count over* (keeps counting past zero, −0:12, in your warning colour) or *Flash* (holds 0:00 and flashes the timer on output). Saved as the timer's end behaviour plus an `endFlash` flag that older cards simply don't have.
- **Card music volume** slider (−40 dB…+6 dB, far left = Off) in the Music column. It changes the level live in the engine while the card's music plays and is saved per card. It sits on top of each song's own level and still goes through the Main faders, meters and limiter.
- **Shuffle** and **Loop** for card music: shuffle plays the ticked songs in random order; loop starts the list again (reshuffled) after the last song while the card is on.
- Verified on the copied show (Dev90): with Shuffle on, card music started on a song other than the first; the volume slider moved to −20 dB during playback without errors; Shuffle, Loop and Flash saved. Not seen: the flash itself and the count-over display, because Video Output is off in the test copy so the card clock doesn't run. The engine level change wasn't measured on the meters.

### Batch 1 of the card panel ideas (in Dev89; next review copy follows batch 2)

- **Warning colours** switch in Timer setup: the countdown follows your show's countdown colour bands, or stays one colour when off.
- **Text size** A−/A+ in Look scales every text, timer and clock part together (shows the largest size).
- **Ends at** under the clock readout: "Ends at 8:42 PM" while running, "Would end at … if started now" when stopped, "Time is up" at zero.
- **Message line** in Look: a short line ("Back at 8:45") placed in the largest empty band of the card so it doesn't cover other parts; clearing it hides it.
- **Duplicate** and **Save look** buttons under the preview: duplicate copies the card into the playlist with a new card id; Save look stores it in your card library.
- Verified on the copied show (Dev89): text size 360→396 px, message placed in the empty band above the title, Duplicate added a second card row, Save look listed "Break timer" in the library, no card errors.

### Review copy — Dev86

- **More timer options in the card panel.** Timer setup presets are now 30s, 1m, 2m, 3m, 5m, 10m, 15m, 20m, 30m, 45m, 1h and 90m (was 5m–60m). The clock strip's ± step choice adds 5s, 10s, 15s and 15m alongside 30s, 1m, 5m and 10m. The card engine's allowed adjustments (`CARD_TIMER_ADJUSTMENTS`) were widened to match, so the new steps work on live timers; fixed-deadline target timers still can't pause. Built; not yet checked in the app because the user's Dev84 was open.

### Review copy — Dev85

- **Card background uses the same compact picker as Text color**: one colour chip that opens the swatches (Midnight, Black, White, Slate, chroma green/blue first), the fine-tune square and hue slider, and the hex box. The separate row of background swatch buttons is gone; the swatches are inside the picker. Built; not yet checked in the app because the user's Dev84 was open.

### Review copy — Dev84

- **Fine-tune colour picker** for card Text color and Background: saturation/brightness square, hue slider, live swatch and hex readout; saves on release; arrow keys adjust (Shift for bigger steps). Opt-in on the shared picker. Verified on the copied show: the square set text colour to #804040 and the preview updated (restored to white).

### Review copy — Dev83

- Shared colour picker: Chroma green and Chroma blue are plain swatches in the grid (names on hover) instead of labelled buttons.

### Review copy — Dev82

- Card font picker shows each font in its own typeface. Fixes the Dev80 bug that saved the display name instead of the font id ("font not available"). Verified with Bebas Neue and Inter. Dev81 was intermediate.

### Review copy — Dev80

- Card font and Text color pickers in Look set one font and colour for every text, timer and clock part, including styled runs ("Mixed" when parts differ).

### Review copy — Dev79

- Card panel grid: Music in a full-height right column; Clock on top; Preview, Playback, Timer setup and Look in equal columns. All controls kept.

### Review copy — Dev78

- Cards page button in the card panel header (navigation only).

### Review copy — Dev77

- Card dropdown moved unchanged into the bottom Properties panel; the gear opens it. Verified: six sections, Play Next in/out works.

### Review copy — Dev76

- Rolled back the Dev72/Dev75 Simple/Advanced panel (reverted 6b4a3a0, c660118); dropdown returned; Dev73 engine card music kept. Dev74/75 superseded.

### Review copy — Dev73

- **Card music now plays through the audio engine**, like any other song: the song's own output (Main unless it has its own), Main faders, meters and limiter, with its level, fades and in/out points. New engine commands `/api/card-music` (play, stop, pause/resume, seek, status) load a separate engine copy of the song that is never registered as a cue.
- It still stays out of the cue system: it is never listed as playing, never changes Play Next or the playlist order, never runs end behaviours, and never triggers groups or ducking. Stop All stops it too.
- Verified in Dev73 on the copied show: card on → the engine played the first ticked song while `playing` listed only the card, and the Main meters showed signal; Next song switched the engine to the second song with Play Next unchanged; Play Next off the card (and the card's timer ending) stopped the engine music.

### Review copy — Dev72

- **Card controls moved from the playlist dropdown to the bottom Properties panel.** The playlist card row is one neat line, and its gear opens the card's properties, just like songs and groups. Show Mode can still open a card's Simple controls.
- **Simple / Advanced** tabs in the panel header, remembered on this computer. Simple: clock strip, preview, Playback (Auto-start, Timer ends) and the music player. Advanced adds Timer setup, Look (with Open in designer) and the full music song checklist.
- Same layout as the old dropdown: a full-width clock strip on top, then bordered sections.
- Checked in Dev72 on the copied show (the gear opens the panel; Simple/Advanced switch). Dev70–71 were intermediate builds.

### Review copy — Dev69

- **Card Music replaces "Assigned audio".** Each playlist card has its own music player. A checklist shows this show's songs and groups (with their colours and trimmed lengths); tick what this card should play. Ticked songs play in playlist order with each song's own in/out points, level, fade-in, end fade and stop fade. A ticked group means all of its songs. An existing single assigned song carries over as ticked.
- **Auto-play music** switch (default on) starts the ticked songs when the card goes on. The music always stops, with the song's stop fade, when that card is no longer on. The player also has Play/Pause, Stop, Next song and seek, and works while the card is off for previewing.
- Independent of cues: it never appears in playing, never changes Play Next, never starts cues, and keeps playing while the dropdown is closed. The internal "Not a cue" label is removed.
- Clicking card switches, choice buttons or song checkboxes no longer leaves keyboard focus on them, so Space and Enter stay Play Next.
- Verified in Dev68/Dev69 on the copied show: card on → ticked music played (song 1 of 188); Play Next off the card → music stopped; Auto-play off → card on with no music. With a real mouse click, the switch toggled and the next two Space presses only moved Play Next. Known limit: card music plays through the Mac's system output in the app window, not the engine's Main routing, meters or limiter.

### Review copy — Dev66

- **Card dropdown controls replaced with the app's own controls.** Auto-start uses the same switch as Autosave and Show Mode in the header. Timer mode, time zone and assigned audio use the app's choice picker instead of plain dropdowns, and the custom background uses the app's colour picker. Clock format is a 24h / 12h / Analog segmented control.
- **Duration is one field** (`m:ss` or `h:mm:ss`, e.g. `15:00`) instead of three number boxes; the 5m–60m presets are unchanged.
- **Clock strip:** Start and Pause are one toggle button, and Reset is an icon. The eight ± buttons are replaced by − and + with a 30s / 1m / 5m / 10m step choice.
- Checked visually in Dev66 on the copied show. The Auto-start row padding fix came after the build.

### Review copy — Dev65

- **Card dropdown cleaned up to match the rest of the app.** It uses the Properties panel pattern: square bordered columns, a title row, and label | control rows divided by lines, with the app's row heights, type sizes and checkbox style. Rounded floating cards and mismatched controls are gone.
- **Clock controls are now at the top**, as a full-width strip: live readout, Set, Start/Pause/Reset and ± adjustments. The ±10m buttons are no longer cut off.
- Below the strip: Preview (with an On air / Up next / Off badge) · Playback (Auto-start, Timer ends: Wait for Play Next / Next item) · Timer setup (mode, one-row h/m/s duration, presets) · Look · Assigned audio.
- Checked visually in Dev65 on the copied show. Dev63 and Dev64 were intermediate layout builds and are superseded.

### Review copy — Dev62

- **Auto-start toggle (default on)** in the playlist card accordion. When the cue before a card ends naturally, the card starts by itself and switches Video Output to the card, with its clock running. This applies whether the card is armed as Play Next or is simply next in the playlist. Turn it off to hold the card until Play Next. Saved per card as `autoStart`; existing cards count as on.
- **When the timer ends: Wait for Play Next / Play next item.** This replaces the old checkbox and stays per card. Play Next always works early. It is hidden for stopwatches and cards without a timer.
- **Accordion redesign.** A large preview with an ON AIR / UP NEXT / OFF badge and live time sits next to a **Playback** panel. The **Timer** panel puts the live controls and the timer setup together. **Look** holds the name, background swatches plus custom colour, text and clock options, with an *Open in designer* link. **Assigned audio** is collapsible and holds the picker and the independent player together. Show Mode keeps only Playback, the live timer and the audio player.
- Verified in Dev62 with the copied show and the full, unmodified video, card not armed (next by playlist order), timer shortened to 10 s on the copy: the video ended naturally at 12:34:45, the card auto-started, and its timer expiry started the next song at 12:34:55 (engine log). Not yet observed natively: Auto-start off holding the card.

### Review copy — Dev61

- **Play Next into a playlist card now stops the playing video, like any other cue.** Previously the card started while the video kept playing underneath it ("over play"). The native card start looked for on-air media through the state summary, which returned nothing at that point, so nothing was stopped. It now reads the engine's on-air cues directly and stops them, including a previous card.
- Card activation is a single main-process step (`cards:play-cue`: apply, select output, start timers). Duplicate activation requests for the same cue (Play Next plus the native `card_play` event) share one run instead of racing each other's output selection and timer identities.
- Verified in Dev61 with the copied real show, full unmodified video, no seek: (1) video playing → Space → video stops, Break timer card on output, countdown running; Space → card and timers stop, next media plays. (2) Video plays to its natural end with the card armed → card starts alone with its countdown running; Space → next media plays and the card stops.
- Known display gap: the transport bar and TIME LEFT show 0:00 / 15:00 for an active card rather than its live countdown. The playlist row shows the running clock.

### Review copy — Dev58

- Start a manually armed Play Next card when the preceding video reaches its natural end, even when that video has no automatic end behavior. Include active-card identity in `/api/state/summary` so output preparation and timer startup accept the playlist card instead of rejecting it.
- Keep playlist-card origin separate from QuickPlay using playlist indices, and add an **Assigned audio** subplayer to the card accordion with Play/Pause, Stop and Seek. Assigned audio uses an independent media element: it never starts another cue, changes Play Next, joins `playing`, or requires preview-device configuration. Card playback does not start assigned audio.
- Verified in the copied real show with the full, unmodified video: natural video end started Break timer as a playlist card and displayed its running countdown on Video Output; the next media cue stopped the card. Assigned audio Play/Pause/Stop/Seek worked independently with native `playing` unchanged and Play Next unchanged.

### Current review copy — Dev52

- Package the current card lifecycle corrections in **DonWells Cue 2.8.2 Dev52**, built from commit `7462edb` and opened for review. Dev49–Dev51 predate these corrections and remain retained but outdated.
- Consolidate the operator documentation around the current workflow: Play Next/Enter/Space/F1 activates a card and its timers; held video frames yield to it, active video and the next valid media cue stop it; and group boundaries, linked media, duplicates, reconnects and stale renderer events follow the guarded lifecycle below.

### Current source follow-up — Identity and reconnect regressions

- Regenerate `card.id` for duplicated playlist cards so a late stop for the outgoing duplicate cannot stop the replacement's runtime. Guard failed identity aborts instead of treating them as successful playback.
- Do not restart ended countdowns on reconnect. Synchronize active-card identity reads and capture `card_play` origin under the state lock so start/stop ownership remains consistent.

### Current source follow-up — Playback ordering and arming

- Ignore stale stopped events and playback snapshots instead of letting them remove a restarted cue. Recompute active groups on every snapshot and route jump-to-card through the same activation path as Play Next.
- Preserve linked-media replacement arming when stopping a card, include active cards in the on-air gate, clean stale output after late apply, and compensate output selection if a concurrent stop wins.

### Current source follow-up — Native identity guard

- Check the native active-card identity at each output preparation/apply/timer boundary instead of relying on renderer event timing. Valid new cards are not blocked, and stale preparation cannot restart playback after another cue takes over.

### Current source follow-up — Play Next ownership and races

- Keep the current card when a next media item is not ready, but stop it once a valid next play attempt begins. Linked-group children now retain card ownership during video playback, and GO waits for an in-flight Up Next write instead of silently dropping the action.
- Synchronize native card/link state access and prevent late card preparation from applying output or restarting timers after the cue has already advanced.

### Current source follow-up — Stale linked media fallback

- Play cards independently when a saved linked audio/group UUID is missing or fails to start, with a visible warning instead of rejecting the whole cue. A stale link no longer prevents Play Next activation or timer startup.

### Current source follow-up — Play Next reliability audit

- Stop the outgoing card on the next non-card play attempt, including when preparation fails, so card-to-next cannot leave a stale active card behind. Preserve linked-media ownership.
- Do not let a renderer without the native card bridge stop another client's active card after a local output error. Reconnect snapshots now include the active card's trigger sequence so stale outgoing-video events cannot stop a replacement card.

### Current source follow-up — Play Next across group boundaries

- Advance from a card at the end of a group to the next media item after that group, including nested group boundaries. Apply the same traversal to the renderer's fallback next-item calculation so reconnects and unarmed cards do not get stuck.

### Current source follow-up — Video-end card visibility

- Show the activated manual card as soon as its cue starts even while the previous video's final frame is held. Only actively playing video suppresses the manual card; a completed video's held frame no longer prevents the card from appearing or its timer from running.

### Current source follow-up — Reliable card activation

- After native GO accepts a playlist card, explicitly apply the card runtime and start its timers through the normal output path. Automatic transitions still use the card event path. A late renderer event can no longer leave the card cue armed without its picture or timer starting; output preflight failures stop the false cue. Apply the selected-card/F1 path through the same guaranteed activation. Automatic transitions still use the card event path. A late renderer event can no longer leave the card cue armed without its picture or timer starting; output preflight failures stop the false cue.

### Current source follow-up — Video-to-card event ordering

- Prevent stale outgoing-video status events from stopping a newly activated card. Only a video cue with a newer trigger sequence can stop a card, preserving the video-to-card Play Next handoff while still stopping cards when video genuinely takes over.

### Current source follow-up — Card exit and timer stop

- Advance away from a card even when **auto cue without end behavior** is disabled; cards default to the next sibling for manual Play Next. Entering a card still uses native GO and starts its timers.
- Stop and clear the card runtime on `card_stop` and Return to cue picture instead of merely deselecting output. Leaving a card now stops its clocks/timers rather than letting them run behind video or the next media item.

### Current source follow-up — Native card GO and video handoff

- Route playlist-card Play Next through the same native **GO** command as other media, so reaching a card activates it and starts its timers instead of relying on a separate renderer transport shortcut.
- Stop active cards and their timers when a video cue starts. Video no longer leaves a playlist card running in the background; linked media and assignment state are unchanged.

### Current source follow-up — Playlist transport consistency

- Remove the separate **ON** button from playlist cards. Cards remain independent media and are played through the same Play Next/Enter/Space transport as other media, without a second playback path or changes to linked media, timers, editing or assignment state.

### Current source follow-up — Linked card media

- List groups before audio files in the linked-media picker, matching the existing destination picker order.
- Add **Linked media** to playlist-card accordions. Choose an audio file or safe group to start with ON/Play Next as one combined cue. Next media, Return and Stop All stop both; deleting either participant clears the combined cue. Group cycles are rejected and QuickPlay copies remain ordinary exclusive cards.
- Choose **Play next playlist item when linked media ends** to advance after the linked file/group completes. Off by default, the card stays on output and Up Next is armed. This explicit link is the only card/audio overlap; ordinary cards retain exclusive playback and group/audio card assignments are unchanged.

### Current source follow-up — Shift-add after Up Next

- Hold **Shift** while adding a card, group, imported media, QuickPlay item or dropped OS file to insert it immediately after the current Up Next item as its sibling, including inside nested groups. Batch imports retain their file order. Without Shift, new cards and other additions append normally; existing drag/reorder behavior is unchanged. Shift-click the Add/Import button or hold Shift while choosing a gallery card.

### Current source follow-up — Generic time tools and playlist controls

- Add direct generic time-tool choices: **Countdown timer**, **Stopwatch**, **Countdown to time**, **Timer progress bar**, **Timer progress ring**, **12-hour clock**, **24-hour clock**, and **Analog clock**. Tool names describe time behavior only; Break timer and other named presets remain editable card compositions, not special timer types. Existing saved cards retain their names and sources.
- Expand each playlist card's accordion with timer mode, hours/minutes/seconds and quick-duration editing, target date/time, clock format and time zone. Live timer controls provide Start/Pause/Reset, direct time entry and ±30-second/1/5/10-minute adjustments against the current native card/run identity. Editing saves the independent playlist card and does not activate output.

### Current source follow-up — Cards as active playlist cues

- Make playback exclusive: starting a playlist or QuickPlay card stops other media before taking output instead of playing over audio. Starting other media stops the active card. QuickPlay keeps its independent runtime origin and does not alter the playlist Up Next target. The native ProjectState records the active card and its trigger order, exposes it in playback state and reconnect snapshots, and resolves the following item through the same trigger/play path as audio. Playing another media item stops the active card and restores ordinary cue/assigned-card routing; **Return to cue picture**, Stop All, project reset, and deleting the card or its group clear it too.
- Mirror native `card_play` and `card_stop` events into active cues and guarded card output. Failed card preflight stops the false active cue, and stopping one card cannot hide a different QuickPlay card. Playlist ON now calls the same `playItem()` command instead of maintaining a separate renderer-only card position. QuickPlay remains independent of playlist-cue ownership.

### Current source follow-up — Recovered streamlined improvements

- Integrate the abandoned streamlined localization work without losing 2.8.2's immediate English fallback. Load the catalog and only the needed language trees through trusted IPC, share successful/in-flight requests, retry failures, and fence saved/system/server locale races.
- Combine the read-only Pre-show readiness report with explicit Level Check and Video Check controls/findings in one non-modal workspace. Settings keeps one entry into that workspace instead of duplicate execution controls. Opening or focusing the panel does not start playback or a video check. Existing on-demand Deno/yt-dlp initialization is retained.

### Current source follow-up — Fader range and readability

- Cap cue gain controls at **+12 dB** instead of +10 dB in Properties and playlist level fields; group gain behavior is unchanged. Use sharper system-font numeric labels with tabular alignment and no synthetic font styling for fader values and scale markers.

### Current source follow-up — Focused Cards workspace layout

- On wide Cards windows, place the selected-part tools beside the canvas instead of giving them a separate full-width row below it. This lets the 16:9 preview use more of the available space while keeping Content and Position & size visible.
- Fold the less-used Text style, Transform, and Warp & animation controls into one **Style, transform & motion** accordion. Cards and Built-in cards also fold closed so Parts can use the left rail's height. No editing, saving, assignment, or output behavior changed.
- Use the previously empty lower-right area for a readable horizontal card catalog, leaving Parts with the full left rail. Keep timer setup with the selected timer's other controls rather than above the canvas.
- Make numeric values compact right-aligned fields with labels beside them instead of stretching them like text inputs. Keep timer setup and canvas sizing on compact rows so common controls fit with less scrolling. Use short X/Y/W/H labels, keep the font-size label visible, and prevent timer thresholds from being clipped in the detached window.
- Align timer setup, font family, size, color and text alignment on consistent two-column grids. Make canvas dimensions wider and remove number spinners that obscured their values.
- Open Built-in cards across the full workspace with a readable responsive control grid. Add background color swatches for Midnight, Black, White, Slate, Chroma green and Chroma blue without changing the existing default or custom color picker.
- Allow ordinary wheel/trackpad scrolling through the horizontal card preview strip. Rename unlocked parts directly in Parts with double-click or F2; Enter/blur commits and Escape cancels.
- Replace decimal-minutes timer entry with hours/minutes/seconds fields and 5/10/15/30/60-minute quick durations. Add a time-zone suggestion picker for clocks while preserving custom zones and existing timer semantics.
- Cache card font faces per host document and resolve font URLs from that document, so detached Cards does not reuse main-window faces. Cards saved with another bundled-font revision use this build's copy of the same family with a portability warning instead of being blocked by a revision-only error.
- Add **Current** to the Card picture controls in Properties. It assigns the current Cards draft for the same show through the existing guarded snapshot/save path, including individual audio files without video; no preset is required and Apply/output/timer state is unchanged. Align the mode, saved-card gallery and Current/Edit/New actions in a responsive grid; the gallery loads the shared card library and premade designs directly, avoiding stale dropdown contents.
- Streamline shared card internals: Settings and Cards now use one built-in card status/config writer with coalescing and retry; standalone/assigned output uses one font/image/rendering preflight; audio/card/group Play Next uses one depth-first successor helper. No UI redesign or diagnostic behavior rewrite.
- Tighten manual card operation: ON replays ended countdown/target timers without resetting running/paused timers; quick editing shows duration only for countdowns, a local target date/time control for fixed-deadline timers, and no impossible auto-advance option for count-up timers.
- Record playlist/QuickPlay/designer playback origin in the shared native runtime so detached QuickPlay cannot inherit timer-expiry playlist advance. Mixed sequencing selects the first audio/card inside a following group, and Space/F1 card failures now use visible header warnings.
- Move the standby/audio/group card gallery out of narrow property rows into a bounded modal picker with focus return, Escape and outside-click close. Selecting Cards no longer stretches or breaks the Settings/Properties layout.
- Track the current manual playlist card as a real show position. Idle Play Next can select a first card, continues from the last ON card even with no active audio, and returns to regular media sequencing after a successful audio/group start.
- Make playlist cards a compact one-at-a-time accordion. Headers retain name, timer/clock, Up Next, ON and edit/delete controls; the chevron reveals preview and quick-edit tools. New cards start expanded, existing cards start collapsed, and expanding one closes the previous card.
- Keep real video/held/cue pictures authoritative over manually selected cards; card timers may continue while the picture is video, but the card no longer covers it.
- Make mixed audio/card playlists work through Play Next, Enter/Space, F1 and MIDI. Cards are armed and fired manually with no time-to-next field or default automatic advance; turning a playlist card ON arms its following sibling. Leaving a card for audio restores ordinary cue/assigned-card output routing.
- Add per-card **Play next playlist item when the timer expires** (off by default). Countdown/target timers crossing from positive time to zero trigger the shared Play Next path once per crossing; count-up timers never auto-advance.
- Make standalone playlist cards timed media: each row shows its first timer's live value or a clock readout, plus a visible **ON** button and ON/running/paused state. **ON** (also QuickPlay/GO) validates and selects the card, then starts every timer through the guarded native runtime; clock-only cards switch on without audio or a timer operation.
- Add the usability polish batch: gallery choices insert before the selected playlist item; selected standalone cards expose card name, common text parts, background color and timer H/M/S inline with show-save feedback but no output change; multi-selection drops onto card rows preserve item order and reject group/descendant cycles; QuickPlay card move/remove paths retain project guards for attached and detached windows.
- Make audio-file card targeting faster with a direct **Selected audio** destination and **Find audio…** search (cue number, title or filename) for shows with more than eight audio cues. Enter chooses the first search match; assignment remains explicit.
- Expand the premade starter gallery from 5 to 15 designs while retaining every original default: add Starting shortly, Coffee break, Lunch break, Q&A, Please take your seats, Session in progress, Announcement, Thank you/closing, Sponsor thanks and Speaker lower third. Premades remain ordinary editable drafts; **Save to My cards** creates a separate user preset and never overwrites the supplied default.
- Treat standalone cards as playlist media for organization and firing: drag/reorder them with other items, drop them into QuickPlay, use a visual card tile or its assigned hotkey to Show, move cells, and remove a QuickPlay designation without deleting the playlist card. Audio-file and group card attachments remain available through the same gallery.
- Rename audio Properties' **Cue picture** control to **Cards** and use the shared visual gallery there.
- Unwrap Vue proxies before cloning card documents, modules and typography so standalone Show/GO and style/draft operations do not fail with `structuredClone` DataCloneError.
- Put simple **Clock format** and **Time zone** controls in the same immediate setup row pattern as timers; remove the duplicate clock controls from Content & appearance.
- Place **Add Card** directly beside **Add Group** in the playlist header. It opens a searchable visual gallery of **Recent**, **My cards** and **Premade cards**, with **New blank card** and secondary **Import .dwcard…** actions. Choosing a card immediately inserts a portable standalone `card` playlist item without creating audio or opening the Cards page. The same gallery replaces the saved-card dropdown in **Properties → Cards**, so standalone and attached cards use one selection workflow. Its native picker is explicitly titled **Add Card to Playlist**, not **Import Video Card into draft**. The row provides preview, Up Next/GO, explicit Show, Edit and Delete. Card editing uses the guarded draft/Replace path; Show validates fonts/images before output. Remove the redundant top Cues/Cards buttons; card file operations remain on the Cards page and opening that page never triggers a file dialog.
- Separate **My cards** (user-saved designs) from **Preset cards** (starters and supported built-ins) in the card strip without changing existing drag order. Rename the toolbar action to **Save to My cards / Update My card** and retain **Save a copy** plus portable `.dwcard` export.
- Add **All audio in playlist** to Cards assignment and rename the existing destination **Playlist standby** to make the distinction clear. Bulk assignment uses one validated snapshot for every audio cue, reports progress, performs one initial playlist sync rather than resyncing every cue, saves once, preserves independent cue pictures and does not Apply, start timers or open output. Partial progress is reported rather than hidden if a cue changes mid-operation. Mixed cards on different cues are labeled accurately instead of using the first card's name.
- Add direct **Set time** entry to live card timer controls. Accept seconds, minutes:seconds or hours:minutes:seconds through a guarded native set operation that preserves runtime/source identity, target-deadline behavior, stopped/running state and all literal adjustment buttons.

### Current source follow-up — Parts access and detached appearance

- Keep **+ Part** as the single insertion menu for new parts, saved parts and portable `.dwcard` fragments. Move selected-part **Save parts / Export parts** beside the existing duplicate/delete/order actions, removing the repeated reuse form from the Parts list. Preserve the same draft/import/save commands and optional preset saving.
- Give the card catalog and legacy built-in settings bounded local overflow so they no longer consume the whole Parts rail. Keep add/selected-part actions outside the scrolling part collection. Retain reachable overflow in genuinely small windows; use the actual editor height for compact spacing rather than the outer viewport.
- Put precise position/size fields before alignment/nudge controls. Shorten style-copy controls and move their explanation to a tooltip; align weight with the other numeric text-style fields. Preserve all underlying styling and transform controls.
- Preserve the show's accent and document direction/language when detaching Cards. The detached shell previously copied `#app` but omitted the accent inherited from `<html>`, reverting to the default purple. Observe both owner roots so appearance changes follow the same mounted editor.
- These follow-ups are source-only and are **not in Dev18**. Native Dev18 review exposed Parts crowding and inspector scrolling; a speaker timer rendered without a visible font error docked and detached, which does not establish resolution of every reported font issue. The new layout and detached appearance still need native observation. No tests, new packaged copy, playback or physical-output activation in this follow-up.

### Current source follow-up — Shared visual-card catalog

- Bring editable starters, supported built-in visual designs and saved cards into the designer's existing thumbnail grid. Use stable IDs, preserve saved-card ordering, and allow drag or Alt-arrow ordering across the combined catalog. A tile opens an editable draft; it never calls Show or starts diagnostic audio. Keep a direct New blank card action rather than a second creation dropdown.
- Preserve the current playlist/group/audio-file destination when starting another design, opening a preset, importing, or editing a copy of the applied/built-in card. Keep unsaved-draft replacement confirmation and stale destination checks. Discard a delayed import/recall if a newer draft request or destination choice superseded it; do not silently redirect it.
- Cancel pending card loads and draft-replacement prompts immediately when **Use for** or the show changes, including when no assigned-card edit context exists. If assignment commits but saving the show fails, retain the editor's new picture reference while still reporting the save error; do not mistake the next edit for an external replacement.
- Decode visible card images, active pattern masks and active brand logos before explicit Assign or Apply. Report the affected part and keep the previous picture/output on failure; hidden parts, disabled masks and unused logos do not block the action. Decode sequentially and reuse each result only within that action, without adding a background checker or player. Preserve post-await destination/draft guards. Apply failures use the existing action alert rather than permanently disabling Apply; retries still perform the checks, and preview diagnostics remain owned by the preview.
- Keep video players out of library thumbnails, including nested groups; show a static video marker instead while preserving real editor/output playback. A failed thumbnail image now falls back to Preview unavailable instead of presenting broken artwork as a ready preview.
- Render the chosen custom logo in the brand pattern instead of always substituting the app icon. Keep the existing icon when no custom logo is set; legacy built-ins and designer copies share this correction. Native appearance remains unconfirmed.
- Add a strict, data-only visual-pattern part for artwork not faithfully expressible as existing modular parts. Existing v1 cards remain v1; cards containing patterns use v2. Rendering, designer copying, fragment insertion, assignment and portable-file readers share the representation. Older app copies do not support v2 pattern cards. Existing built-in settings remain readable; AV Sync stays on its explicit diagnostic route.
- Feed passive artwork explicit size/time; suppress its clocks, motion and particle player in thumbnails while retaining intentional motion on live rendering. Isolate SVG resource IDs and control radio groups between simultaneous previews; repair the brand pattern's unresolved corner-radar reference. Do not expose the native window-drag region inside a modular pattern part.
- Keep Cards selectors in their actual window: docked controls retain the current Reka menus; detached controls use the same styled native selectors to avoid the library's main-document pointer listeners. Close open menus on detach/dock without remounting the editor or discarding its draft/history. Native operating acceptance remains outstanding.
- Source-only work: non-test typecheck, relevant Electron syntax checks, tracked whitespace and new Cards source whitespace checks passed after the final catalog-order and drag-region edits. Native appearance, full workflow, save/reload/export, fonts and docked/detached usability remain unconfirmed. No tests added/restored/run, packaged copy produced, physical output activated or original show changed.

### Current source follow-up — Direct card assignment and automatic fallback

- Add a show-saved **Show card when no video** toggle, on by default for new and existing shows. Automatic selection respects playing video, held frames, cue/group/playlist still images and deliberate manual/built-in overrides. With no assigned picture, the applied card is the fallback; the toggle never opens or enables output.
- Put **Use for → Playlist / named group / individual audio file → Use this card / Replace card** beside the design, using an independent snapshot of the current draft. All card compositions use this same flow: text, images, clocks, timers and mixed layouts, whether newly made, recalled or imported. No required starter, timer content, preset-saving prerequisite or additional setup tab. Include playlist cue numbers so repeated group/file names can be distinguished. Validate rendering/fonts before assignment; keep removal separate and do not clear a remaining still image when removing a card.
- Follow the playing audio group's picture rather than changing to a different group's Up Next picture between songs. Start group/playlist break clocks at the music's play edge, retain one clock across songs and brief follow handoffs, and keep them in the native process so opening/reopening video output does not restart the break. Assignment alone does not start timers or change the manually applied card.
- Compare assigned pictures by JSON content rather than object-property insertion order, including nested card parts. Native key sorting must not make an unchanged card look replaced and cancel an assignment or misread its acknowledgement; actual value/array-order changes still count as changes.
- Tie manual timer commands to the selected card and clock generation, retaining an unavailable selection instead of silently targeting another clock. Fresh clock identities use an in-memory sequence so browser output is not dependent on HTTPS-only UUID creation; resetting/adjusting the same clock retains its identity. Timing setup and portable card files are unchanged.
- Restore the designer's space when docking Cards back into the main window: close Settings on entry to Cards, not only when its tab is clicked. Explicitly opening Settings remains available; draft and playback state are untouched.
- These are source changes; native assignment/save/reload and docked/detached usability still need direct observation. No tests added, restored or run; no physical output activated.

### Current source follow-up — One-surface card designer

- Remove the Design / New-open / Canvas-size / Timer-setup / Built-in navigation and the Edit / Layout / Effects inspector tabs. Keep the canvas mounted beside saved cards, Parts and built-in controls; show selected-part content, position, transforms, warp/animation and text styling together in a compact property grid.
- Put canvas dimensions/output sizing beside the canvas and selected timer setup directly above it. Preserve timer-source naming/sharing, independent copies, unused-source removal, preset ordering, Undo, portable files and separate Apply/picture/live-timer actions. Reflow the same controls in smaller windows instead of adding navigation. Long collections and genuinely small windows retain overflow rather than clipping tools.
- Source typecheck and whitespace checks passed during implementation. Final native visual/workflow review is still outstanding; no tests added, restored or run and no physical output activated.

### Current source follow-up — Assigned pictures and shared grid lines

- Offer None / Image / Card in existing individual audio-cue, group and playlist standby picture controls. Saved-card selection copies the design into the show rather than linking to the preset library. Preserve embedded media and bundled-font identities, capture project timer colours at assignment, and preflight rendering/fonts without applying the manual card, selecting output or starting timers.
- Route an audio cue's assigned card through its picture slot while it plays. Keep actual video behaviour and the manually selected card/built-in output override. Resolve idle standby from the nearest assigned group containing the engine's Up Next, then the playlist; selecting a row does not change this source. Automatic cards use a separate stopped runtime, independent of the manually operated card/timers.
- Keep card and image assignments mutually exclusive, including capture, clear and capture Undo. Include externally linked group standby images when exporting a project; card assets remain embedded in the show snapshot.
- Reduce Cues/Cards navigation and Cards toolbar height. Give Video Output six equal tiles on shared heading/control grid lines, consistent section titles and compact framing rows. Remove the duplicate standby-picture listing from Settings' capture tile; the dedicated standby choice remains visible alongside it. Narrow windows reflow the same tools rather than introducing more tabs.
- Non-test typecheck and whitespace verification passed during implementation. Native assignment/save/reload/export, font loading and final docked/detached/grid usability still require review; these source checks do not establish operator acceptance. No tests added, restored or run; no physical output or playback controls activated.

### Current source follow-up — Common card tools together

- Combine Content, Style and timer Colors into one Edit view. Keep words, fonts and common appearance together; show timer duration, mode, at-zero behavior, display and colors without switching between those views. Layout and Effects remain available; selecting another part starts at Edit.
- Replace the duplicate Inspector heading with the selected part's editable name, Lock and Visible controls. Arrange common font controls in two compact rows and timer thresholds/colors in a small grid. Keep clock format/time zone before typography; omit irrelevant font controls for analog clocks and timer bars. Give narrow Parts actions room rather than clipping their labels.
- Rebind the canvas ResizeObserver to its actual owner window after dock/detach so the complete artwork stays centered and resizes within the preview. Open shared choice pickers in their trigger's owner document instead of leaving their menus in the main window.
- Keep standard-size controls while tightening short-window inspector spacing and placing the timer color-mode label beside its selector. Browser review at 1024×720 shows the common timer setup, font controls and all three color thresholds together in the detached window, with the complete canvas visible. This is component-level evidence, not native workflow acceptance.
- Browser-only component review found and corrected the timer inspector's off-screen column and excess height. The Speaker timer's common setup, fonts and three custom color thresholds fit at 1024×800 without inspector scrolling; text and clock editing were reviewed at 1280×720. Small windows, expanded advanced options and long user content can still require local overflow. This is not docked/detached native acceptance or confirmation of the reported native font error.
- Non-test typecheck passed. No tests added, restored or run; no packaged build, app reopening or physical output activation.

### Current follow-up — Visible output grid and independent Cards

- Give Cards its own Settings navigation tab outside Video Output. Open the existing Cards workspace directly and dismiss Settings, without mounting another editor. Remember the previous Settings tab for next time. Clicking the main Cards tab also dismisses Settings so the designer is not covered.
- Replace Video Output's inner tabs with one visible compact grid: output display/status, framing, signal format, picture sync, standby image and capture. Keep fields proportionate, frame size and Apply on the same line where space allows, and all related controls visible rather than hiding form rows. The grid adapts to narrower windows; only the Settings body overflows when space genuinely runs out.
- Expose signal and available timing controls without another disclosure panel. Shorten the picture-sync explanation without changing its 0–500 ms range or native operation.
- Browser component inspection at 1400px and 1024px widths informed the grid correction; the final 1024px layout fits the available browser-only controls in a 440px panel. A real Cards-tab click closed Settings, selected the shared Cards workspace and retained Video Output as the previous Settings tab. This preview has no native bridge or loaded show, so it cannot establish the height of native-only controls, font-error resolution or native workflow acceptance. No tests added, restored or run; no physical output activated.

### Source follow-up after Dev9 — Card font checks

- Use the same rendered-font selection for preview loading and Apply preflight. Analog clocks and timer bars no longer require fonts they do not draw; clock/timer layers ignore unused styled-text runs. Text, numeric clocks/timers and ring labels retain their font checks, including base text metrics and styled text runs. Missing fonts actually used by a card still block output.
- Non-test typecheck and whitespace verification passed. This follow-up is not in Dev9; the cause of the operator's reported font error still needs native confirmation. No tests added, restored or run; no output activated.

### GUI batch through Dev9 — Detachable Cards, compact design tools and Video Output

- Add Detach / Dock Cards, moving the existing editor rather than opening another draft. Carry the selected part, unsaved edits and Undo history between windows; restore the editor when the child window closes, including closures that skip unload events. Match the app theme and block the detached editor during parent decisions/recovery/settings. Opening or moving Cards never opens audience output or starts a timer.
- Keep the canvas between compact Parts and Inspector panels. Use in-place Design, New / open, Canvas size, Timer setup and Built-in cards views rather than a growing page. Split selected-part Content, Style, Colors (timers), Layout and Effects; group advanced effects by tool. Put timer duration/mode/at-zero/display in two rows. Keep common part actions in one icon row, with accessible names and tooltips; retain overflow for small windows and long user-created lists.
- Rearrange saved cards and built-in choices by dragging, with Alt + arrow keys as an alternative; remember the operator's order. Drag parts within their group to change stacking order, keeping locked groups protected and design Undo available.
- Resolve bundled card-font URLs relative to the app's actual document instead of the filesystem root. Register loaded faces with the document hosting the canvas so detached previews use the same fonts. Show specific loading errors and Retry fonts instead of only a generic preview failure; keep output preflight safeguards. Refresh the existing icon subset so detach, duplicate, remove and stacking controls render as icons, not literal names.
- Rework Video Output into persistent display/status/session controls and in-place Picture framing, Signal format and Standby & capture views. Keep the display picker bounded, Canvas/Scaling/Frame size together and numeric fields short rather than stretching controls across the panel or restoring sparse columns. Remove the nested pane scrollbar; the Settings body remains accessible when a window genuinely runs out of room. Reuse installed Reka tabs for linked panels and deliberate keyboard activation without changing native output commands. Center shared button contents and the built-in card choices.
- Follow-up layout review uses the frontend-design guidance and the installed Reka 2.11.0 documentation, not a new framework. The updated Video Output component was reviewed at 1400px and 1024px widths in a 380px-high Settings panel, including arrow-key focus without accidental tab activation and Enter activation. No native bridge was supplied to the preview; unavailable-engine errors remain visible rather than hidden.
- Non-test typecheck and whitespace verification passed. Browser review of the actual UI components covered the 1280×720 designer, 1200×800 detached editor, font/icon rendering, closure/reattachment with an edited selected part and subsequent Undo, and compact Video Output. The browser has no native bridge; this is not native save/output or loaded-project acceptance. No tests added, restored or run; no physical output activated. Package status is recorded in DEV_BUILDS.md.

The following sections describe earlier source increments included in this batch; their source-only labels record their original delivery state.

### Earlier source increment — Operator GUI detail pass

- Align the Parts, Canvas and selected-part inspector headers to the shared panel height/type. Keep Parts and Inspector headings visible while their contents scroll, leave room for keyboard-focused controls under those headings, and remove the inspector fieldset's browser-default inset. Preserve selected-part colour on hover.
- Replace advanced typography's internal property names with readable labels and units. Keep numeric values aligned with tabular figures and shorten repeated transform guidance; no controls or card capabilities removed.
- Restore an explicit keyboard-focus outline on shared form controls, including sliders, without changing their layout. Match native selects, checkboxes and other form controls to the selected light/dark theme.
- Keep icon buttons from being squeezed by neighbouring text. Truncate constrained button/Properties-tab labels cleanly, retain their full labels as tooltips, and turn picker chevrons upward while open. Identify QuickPlay settings/removal controls by slot number as well as cue name, without moving controls or changing Show Mode geometry.
- Narrow picker key interception to navigation and typing instead of swallowing every key. Escape closes the menu and restores its trigger without triggering Stop All; our wrapper leaves unrelated modified/function shortcuts available to the app.
- Browser component review covers Cards at 1280, 1024 and 640 widths, both themes, the aligned headers and selected-part styling; Settings review covers the visible keyboard-focused font-size slider, dark picker, typeahead and Escape dismissal without changing the selection. Properties/loaded QuickPlay changes are source-reviewed only. Native persistence/output and complete native usability remain unestablished. No tests, new framework, playback/native-operation changes, packaged build or Dev-bundle changes.

### Source only — Shared operator GUI refinement (not packaged)

- Unify the operator UI around neutral dark/light surfaces, shared rounded controls, restrained shadows, clear keyboard focus and consistent type. Apply the same treatment to the header/clocks, cue rows, QuickPlay tiles, Properties, Settings and the Cards workspace. Keep red live, green next, white operational labels and the striped Stop All treatment; preserve the waveform's full available width.
- Reuse the installed Reka primitives for Cues / Cards tabs and inline setting pickers rather than adding another UI framework. Keep tab activation deliberate, preserve mounted workspace state, and retain separate draft editing, preset saving, Apply, timers and picture selection. No audience-card artwork or playback/native-output changes in this visual pass.
- Give Cards clearer toolbar/panel hierarchy, selected-part contrast and themed editing handles without adding another workflow or panel. Keep the existing fonts, icons, portable designs and advanced controls.
- Replace expanding inline choice lists with themed, collision-aware popovers. Preserve the caller's string/number values, including an empty-string choice, through internal option IDs. Contain menu keyboard events so Escape closes the menu and restores trigger focus rather than reaching transport shortcuts.
- Make Settings controls roomier and reflow Audio/UI forms into two columns in compact panels and one in narrow panels. Wrap narrow Settings navigation into two readable rows instead of clipping tab names.
- Browser component review covered Cards/header in both themes at desktop/compact sizes and the Settings/picker refinements at desktop, compact and narrow sizes. It does not establish loaded cue/QuickPlay/Properties or native persistence/output acceptance. No tests added, restored or run; no new packaged build or changes to existing Dev bundles.

### Source only — Development test removal (not packaged)

- Remove first-party development test suites, fixtures, harnesses, self-test hooks and test-only build/CI/package commands. Delete temporary review reports, screenshots, generated test profiles/shows and staging materials; remove obsolete developer test instructions. Preserve application features, normal build tools, dependencies, user projects/media and existing numbered Dev bundles. No tests added or run and no new packaged build.

### Source only — Cards usability second pass (not packaged)

- Replace the designer’s internal Design / Live / Built-in tabs with one editing workspace. Keep Parts, a larger canvas and the selected-part inspector together; put explicit applied-card/output actions and live timers directly below, and built-in cards in an expandable section. Keep the existing Cues / Cards tabs and app styling.
- Open saved presets and portable files directly into the editor, retaining confirmation before replacing unsaved work. Keep reusable group insertion under Reuse parts rather than forcing every open through an intermediate preview. Preserve preset update/copy identity and separate Save, Apply and output selection.
- Make adding common parts one click. Put text, bundled font, size, color, alignment and familiar Bold/Italic controls first; leave exact weight, styled-part appearance, transforms and effects available under advanced controls. Keep styled words directly editable. Place timer duration/mode/at-zero behavior together and retain all literal ±30-second/1/5/10-minute live adjustments.
- Move canvas sizing and shared-source setup below the main editing area, shorten guidance and group layer/timer actions. On smaller widths, keep Parts before the canvas instead of hiding them below it. Label Apply as Update on output when the custom card is already selected. No tests or new test materials, packaged build or changes to existing Dev bundles.

### Earlier source increments — Card workspace and workflow corrections (not packaged)

- Add **Retry saving card settings** after a built-in settings write fails. Keep the edited values available instead of requiring the operator to change a control again. Retry uses the same serialized settings writer, cannot duplicate a pending request, and disappears after success or a newer successful edit. A picture-selection failure does not offer a misleading settings retry. Controlled workspace regressions cover failure/retry/coalescing; native acceptance remains pending.
- Add primary **Cues / Cards** tabs, outside Project Settings. Keep show transport available, retain both workspaces and draft/selection/Undo state, and mount Cards only on first use. Settings now routes to Cards instead of owning a second designer. Opening/switching tabs never applies, selects picture, opens output or starts timers; leaving the active designer cancels unfinished canvas gestures.
- Rework Cards around **Design**, **Live card & timers**, and **Built-in cards**, using the app's shared colors, fonts, controls, focus rings and panel headers in dark/light themes. Keep a prominent canvas between Parts and the contextual inspector; collapse starter/library, sizing and advanced sections when not needed. Put selected-timer duration/mode near the top, show draft/save state, and keep save/copy and explicit Apply together. Preserve portable fonts, parts, reusable presets, transforms, color bands and all literal timer adjustments.
- Isolate local card-editing keys from hidden cue/QuickPlay actions while preserving Stop All, Settings, visible transport and commands forwarded from detached QuickPlay/video output. Move built-in settings to one workspace writer with coalesced changes, stale-refresh protection, visible failures and acknowledged checkbox state after failed selection. Regression checks cover these boundaries. Component-only browser review covers 1440/1024 layouts, both themes, starter selection and a 2.5-minute timer edit; it is not full native or copied-real-show acceptance. Refresh the existing generated UI-icon subset using the repository script, and extend static safety assertions for cue-only Preview/Properties placement. No new package or changes to existing Dev bundles.

- Finish pending inspector field changes before switching canvas selection, including locked/nested parts. Previously, selecting first could write unfinished text or numeric edits to the newly selected layer when the field lost focus. Keep the existing changed-document cancellation guard so committed numeric edits cannot be overwritten by stale drag coordinates. A controlled browser focus/change experiment and actual-scene regressions cover the ordering; native usability acceptance is still pending.

- Select and drag unlocked top-level parts directly on the draft canvas, retaining the Move handle. Ignore small click jitter, keep movement in scene coordinates under zoom/transforms, and commit only once on release. Escape/cancellation or a changed scene discards the preview; selecting a new part does not cancel its own drag. Leaving Design disables editing and cancels pending move/resize gestures without committing hidden edits. Pointer cancellation/capture loss affects only the matching active pointer. Nested/locked parts remain selectable without moving their enclosing group.
- Make scene editing opt-in for the draft only. Preset previews and audience output cannot select parts, show editing overlays or begin move/resize gestures. Put common content, font, clock/timer and media controls before geometry; reset inspector scroll on part changes, not ordinary edits. Controlled SFC checks cover these behaviors and one-step movement Undo. Native visual/real-show acceptance is still pending; no new build.

- Separate preset-file identity from the fresh runtime identity assigned on recall. **Update preset** now replaces the opened library preset; **Save a copy** creates a separate entry and makes that copy the current save target. Preserve the source target when inserting a preset as a group; clear it when starting/importing a separate draft. Retain the target through unsaved-draft confirmation and settings close/reopen. Reject invalid, missing or damaged update targets instead of silently creating/replacing them. A new unassociated preset also gets a fresh file identity, preventing an applied-card draft from silently overwriting a preset through a reused runtime ID. Saving does not Apply or operate output.
- Record the exact snapshot written to disk, not edits made during a pending save. Preserve that clean baseline through settings close/reopen and Undo. Retain the native-operation busy state and preset listing across editor remounts so closing settings cannot start an overlapping save or hide the completed entry. Keep later edits dirty and identify the saved design in the success message. Controlled SFC/native-boundary regressions cover these cases; full native workflow acceptance is still pending.

- Earlier source increment: move the modular designer out of the legacy settings disclosure into a full-width **Video card** tab (superseded by the primary **Cards** workspace above). Put built-in cards in that same workspace, preserving their existing configuration and native operations. Add navigation between Video output settings and the card workspace; show whether the output window is open without opening it.
- Separate **Design card**, **Live card & timers**, and **Built-in cards** views. Keep the draft/selection/Undo history when switching views; switching itself sends no output or timer commands. Keep the applied card name and picture-selection status visible. Move canvas/output sizing into a disclosure rather than crowding the drawing area.
- Put Parts, canvas and the selected-part inspector together at wide widths, with container-width-based fallbacks for smaller panels and independently scrolling sidebars. These source layout changes still need visual review in the full native app; no usability acceptance is claimed.
- Stop feeding applied live timer snapshots into the draft canvas: a running applied timer must not conceal changed draft setup. Add **Edit applied card** using the existing unsaved-draft replacement protection; editing the copy does not mutate the applied design.
- Keep **Return to cue picture** accessible across card views. Use one native command to clear custom selection and stop the built-in card/AV Sync, even without an applied custom card or a current renderer status snapshot. Cancel pending custom selection before awaiting shutdown. Reject a handoff if AV Sync still owns its cue after a failed stop, retain ownership for retry, and show the failure in the card workspace; the playback owner records errors instead of throwing, so awaiting it alone was insufficient. Preserve explicit picture selection, live timer operation and Apply separation. Native interaction verification remains pending.
- Add a corner box-resize handle for visible/unlocked top-level parts, with temporary preview, single-step Undo on release and cancel on Escape/capture loss or changed scene. Account for scene zoom, rotation, skew and mirroring without moving the rendered outer top-left. Preserve fixed text sizes and child coordinates; keep numeric editing for nested/perspective/collapsed cases. Resizing does not Apply, select output or operate timers. No additional dependency or new Dev build.
- Extend the existing SFC regression checks for workspace placement, one shared built-in/custom workspace, draft-preview isolation, view switching, guarded applied-card editing and Return dispatch. These checks are prerequisites, not substitutes for copied-real-show/native acceptance. No new Dev bundle was made; Dev6 does not contain these source changes.

### Dev6 — video-height Card sizing (packaged for review; native visual acceptance pending)

- Default modular Card output to the video picture area's height and scale the entire composition uniformly as that area resizes. Preserve authored canvas dimensions, text sizes, layer coordinates and transforms instead of rewriting the saved design on window changes. Center horizontally; narrower windows may crop the sides.
- Add **Video window sizing** with **Match video height** (default) and **Fit whole card** (no cropping). Keep the design/preset preview fitted to the entire editable canvas. The choice has Undo, takes effect on Apply and is retained through presets/import/export; earlier files without the setting use the requested height default. Invalid/inherited selectors do not override accepted settings.
- Check the actual scene SFC at widescreen, square, short-wide, portrait-design, zero-size and 4K sizes, including sequential resizing, uniform transform, centering, full-card fallback and immutable authored geometry. Controlled checks do not establish native visual or copied-real-show acceptance.
- Build and reveal the full **DonWells Cue 2.8.2 Dev6** macOS arm64 app without launching it. Verify sizing UI, exact bundled card schema/defaults, bundle identity, engine and strict deep signature; preserve Dev1–Dev5. Real native visual/show acceptance remains pending accessible copied user shows and media.

### In development — modular Video Cards (native usability acceptance pending)

- Record the complete modular-card design and requirement-based verification expectations in `docs/modular-video-cards.md`; research Storytold design applications without embedding another application framework.
- Add a versioned, data-only composition model with module/group validation, timer/media references and portable JSON parsing/serialization. Runtime timer fields and unknown executable fields are not imported.
- Add pure timer transitions and a main-process-ready runtime owner: all eight +/- adjustments, pause/resume, hold/overtime and fixed deadlines; transactional layout application preserves running timers. Native IPC now owns this runtime; editor and output rendering remain unfinished.
- Include 29 built-in OFL font families (24,140,224 font bytes), with exact upstream revision, hashes, metadata and original copyright/licenses. Keep original binaries unchanged; omit a redundant 9.2 MB Merriweather pair. The initial editor font picker and shared preview renderer now use these assets; browser/native visual verification is still pending. Bundled CSS does not use installed `local()` font sources.
- Add native draft-only import/recall, portable export, local preset storage and bounded media import. Restrict edits and file dialogs to the control window. Send timer snapshots separately from composition/media data; Apply does not open physical output.
- Add a packaged-font loader with revision validation, missing-font errors and explicit local-font portability warnings. Add design-only Undo/Redo, module duplication/reordering, nested groups, shared timer-source handling and transaction validation; these helpers are not yet connected to a finished editor.
- Add an initial modular design workspace inside existing Video Card settings: selectable layers, text/clock/timer/media/shape/group modules, editable geometry and typography, explicit Apply, preset dialogs and independent live timer controls. Preserve the draft and its Undo history across settings close/reopen in the same app session; reject changed drafts during asynchronous font preflight.
- Add shared scene/module preview components and ordinary editable speaker-timer, break-timer, welcome and chroma starter compositions. Timers support numeric/stacked/bar/ring displays; clocks include analog and digital. Draft media/animations do not autoplay. Direct manipulation and complete reusable styles/groups are not yet finished. The workspace is explicitly marked in development, not ready for live-show use.
- Add perspective corner warping and curved fixed-size text/numeric displays, with preflight rejection of folded/degenerate geometry, unsupported curved graphics and invalid clock time zones. Visual review remains pending.
- Connect the applied scene to the existing audience window with separate Use applied card on output / Return to cue picture controls. Selection neither opens a display nor starts/stops cue audio or card timers. Keep existing cue video slots mounted. A newer Return or legacy-card selection cancels an earlier pending modular selection.
- Capture project timer colors on Apply, including nested modules, so the audience window does not depend on editor-only project state. Keep draft colors linked to project settings until Apply; fixed/custom module colors remain unchanged.
- Add canvas/parent-group alignment, 10-pixel nudges and a Move handle for top-level layers. Drag preview stays off-air and commits one design transaction on release; Escape or pointer cancellation discards it. Nested layers use inspector positioning. Browser/native interaction review is still pending.
- Enforce ancestor group locks for module editing, adding children, removal, reordering, alignment, duplication and base-style paste. The inspector explains inherited locks; a locked top-level layer may still be duplicated as an unlocked copy without unlocking the original.
- Add base-text-style copy/paste and editable rich-text parts with individual bundled fonts, sizes, weights, colors and italic settings. Conversion back to plain text preserves words and line breaks. Base-style paste preserves rich parts and timer source identity.
- Correct shrink-to-fit so styled text runs scale with the base text, and remeasure wrapping instead of relying on a single size ratio. Fixed-size curved text stays separate. These rendering changes require native visual review; no live-show quality claim is made.
- Save/export a selected layer or group through the existing portable-card path, including referenced media/timer definitions and ancestor transforms without unrelated siblings. Insert a preset or imported card as a group without replacing the draft. Insertions use fresh layer/media/timer IDs, preserve source-internal shared timers and commit as one Undo step. Recall/import now opens a separate preview rather than changing the draft on async completion. Preview shows canvas dimensions, source/media counts and renderer/font diagnostics, with explicit Replace draft or Insert as group choices. Unsaved replacement still requires confirmation. Neither preview, save nor insertion changes live output. Add `npm run test:cards` for the existing card checks plus selection/insertion regressions. Native interaction acceptance remains pending.
- Retain per-layer image/video decode failures alongside font/render diagnostics rather than overwriting them. Layout/font edits preserve media failures; successful loads, changed media and removed/hidden layers clear the relevant stale report. Add data-level regression coverage; actual decoder behavior still needs native review.
- Add focused native-boundary and draft-history checks alongside document/runtime/font-integrity checks. Passing these checks does not establish editor usability, output readiness or real-show acceptance. The full macOS arm64 app was packaged as 2.8.2 Dev1 for user review; that is not live-show acceptance.

### Dev2 stabilization — packaged for review; native acceptance pending

- Reset preset/starter action menus after selection so the same item can be invoked again without choosing a different one first.
- Cancel delayed Apply before dispatch when its editor closes during font preflight. Late import/recall/media results no longer act on a closed editor.
- Separate live timer commands from the designer busy flag. Preserve rapid adjustment and Start/Pause/Reset presses in order, recover after a failed command, and cancel queued commands if their card changes or the editor closes. Already dispatched operations are not undone.
- Add bounded actual-SFC lifecycle/command regressions with controlled IPC/font boundaries. These do not substitute for user-made show/native-app acceptance. Packaged as the full macOS arm64 2.8.2 Dev2 app; bundle identity, current stabilization code, engine presence and code signature verified. Dev1 remains unchanged. No physical output was activated.

### Dev3 card designer development — packaged for review; native usability pending

- Add common canvas sizes (HD, Full HD, UHD, portrait, square) and custom dimensions. Resizing is one design Undo transaction, keeps artwork geometry unchanged and does not Apply or change output. Match draft/preset-preview framing to the card’s own aspect ratio.
- Add Fit layout box to canvas/parent group, respecting nested locks and retaining rotation, scale, skew and other appearance settings.
- Add image/video replacement in place, retaining the layer identity, name, layout and animation. Preserve other layers sharing the old asset; omit old bytes from the current document only after its final reference is replaced. Undo restores the old media. Reject wrong media types, stale selections/drafts, locked targets and callbacks after closing.
- Move media-fit choices next to replacement with plain-language Show all / Fill and crop / Stretch labels. Keep position/size visible and move rotation, mirroring, skew and opacity into an expandable section with units and explanations.
- Extend transaction/actual-SFC handler checks for both media kinds, transformed layers, nested/shared references, invalid sizes and IDs, Undo and delayed picker results. These do not establish native visual/usability acceptance.
- Package the full macOS arm64 app as 2.8.2 Dev3, preserving Dev1 and Dev2. Verify bundle identity, current UI text, bundled engine and signature without launching the engine or activating output. Consolidate those package checks in `scripts/verify-dev-mac.cjs`; build record and log remain project-local.

### Dev4 timer workflow development — packaged for review; native usability pending

- Label timer sources and show how many displays use each one, including nested layers. New sources receive distinct default names; operators can edit source names instead of managing a list of identical “Timer” entries.
- Add **Make independent timer copy** for shared displays. It copies setup and changes only the selected display’s source in one Undo transaction, retaining the other displays and native timer state. Apply creates the new source stopped; it does not copy the live remaining time or running state.
- Separate draft timer settings from **Applied timer controls**, with native time readouts, running/stopped status and explicit Reset-stops-timer labeling. Keep all eight +/- adjustments. Fixed-deadline timers disable Pause instead of accepting a click that must fail.
- Keep the applied card operable while a different card is being drafted. Previously, changing draft identity disabled access to the still-applied timers. Live controls now carry their applied-card identity through the queue, preload and native IPC; stale/missing identities are rejected before operating, including when the replacement card reuses source IDs.
- Extend native-boundary, actual-SFC and draft/runtime checks for these interactions, source sharing, nested locks, Undo, naming boundaries and the 64-source limit. These checks are not native visual review or real-show acceptance. No physical output has been activated by this work.
- Package the full macOS arm64 app as **DonWells Cue 2.8.2 Dev4**. Verify bundle identity, current timer UI, exact native IPC/preload/runtime bytes, bundled engine and strict deep code signature; reveal Dev4 in Finder without launching it. Dev1–Dev3 remain present and unchanged by this build.

### Dev5 source-management development — packaged for review; native usability pending

- Add explicit **Remove unused source** beside draft timer setup. It reclaims timer capacity without deleting connected displays, touching applied timers or silently cleaning up running sources. Hidden/nested/locked displays count as connected; removing setup is one Undo step.
- Reject same-card Apply if it would drop a still-running timer source, including a held-at-zero timer or a source started after draft cleanup. The operator can still reach applied controls to Pause or Reset it, then Apply. Rejection leaves the complete applied design and all native timers unchanged. Applying a different card retains its existing explicit stopped-source semantics.
- Fix a late-status draft replacement: after an operator edits back to the original empty design, incoming initial applied-card status must not overwrite their chosen blank draft or erase its Undo history. Untouched drafts still load the initial applied design.
- Check actual editor handlers against the real timer runtime for cleanup/Apply/stop order, plus all three modes, shared/nested displays, atomic refusal, source-capacity recovery and Undo isolation. Native visual and copied-real-session acceptance remain outstanding.
- Package and reveal the full **DonWells Cue 2.8.2 Dev5** macOS arm64 app without launching it. Verify UI text, exact native runtime/IPC/preload contents, bundle identity, engine and strict deep signature. Dev1–Dev4 remain present. Real-show testing requires accessible copies of the user’s saved shows and media; the candidate-local input folder still contains only its README, and its available practice fixture is explicitly null-audio—not real-show acceptance evidence.

### Changed — technician workflow

- Rename English user-facing Test Card labels/help and the native menu fallback to Video Card. Preserve internal keys and saved project formats.
- Add named Chroma Green (#00FF00) and Chroma Blue (#0000FF) buttons to the shared color picker, including Video Card background, foreground, text and grid controls. These select opaque RGB colors; switcher key settings and any card gradients remain operator-controlled.
- Future local builds use incrementing Dev1, Dev2, etc. titles and separate `client/dist-electron/DevN` outputs. Each packaging attempt reserves its number and saves status/timestamps plus a changelog snapshot in `client/dist-electron/build-history`. Failed attempts consume their number; keep history when pruning old bundles. Existing unnumbered apps remain untouched. The numbering mechanism has been used for the full Dev1 and Dev2 review bundles; this does not establish native usability acceptance.

- Make the Properties waveform the primary panel surface: use the full available panel width beside the volume fader, remove the settings-form width cap, and increase the canvas minimum height from 120px to 240px.
- Move numerical timing, fade, and transition controls into an expandable strip below the waveform. Keep all controls, narrow-panel stacking, and visible marker/time readouts; open precision controls by default for multi-selection. Move file analysis and pointer inspection below the waveform.
- Preserve the playlist Locate controls and their navigation-only behavior. Add regressions for newest live playlist cue selection, nested targets, pending/stale Up Next state, and QuickPlay exclusion. QuickPlays are not playlist rows; this does not add QuickPlay navigation.
- Add a visible waveform heading and labeled In/Out time readouts. Increase timeline text to 13px with primary text contrast and suppress overlapping or clipped timeline labels. Native real-show visual review remains pending.

- Increase selected-cue waveform detail from 16,384 to 65,536 buckets per channel and draw to physical canvas resolution, including redraws when display pixel density changes. Streaming intermediate aggregation remains bounded at 65,536 sub-buckets per channel; final response/array sizes increase. This is bucket detail, not sample-level editing.
- Add a peak/RMS/source-outline legend, channel labels, and named In/Out/Fade/Next markers with time readouts. Keep cue-coloured peaks and complementary RMS fills; never substitute peaks for missing RMS.
- Add a pointer readout for source bucket peak/RMS estimates in dBFS, separate from cue gain. Put whole-file source LUFS/true peak and detail count in an expandable section; explicitly distinguish these measurements from live output and trimmed-cue analysis.
- Reserve the timeline ruler from fade shading; avoid colliding canvas marker names while retaining their wrapping text readouts. Enlarge trim grips and zoom/scroll thumbs, improve focus outlines, and let the waveform grow beyond its new 240px minimum when panel space is available.
- Supply the new labels in English across locale files pending translation.

- Put Pre-show Check, Level Check, and Video Check together in a persistent strip above the Settings tabs, reusing the existing controls.
- Keep the Level Check exit control available even when no eligible cues remain.
- Prepare online-import tools when needed rather than initializing/downloading yt-dlp and Deno at ordinary app startup. First use may still require tool preparation.

### Fixed — Level Check

- Make the Stop button stop the current audition instead of invoking Play; align its tooltip and accessibility label with the action.
- Exclude waveform buckets beyond a cue's out point when selecting the loudest audition window, and clamp the selected peak to the trimmed range.
- Prevent delayed Next/Previous operations from starting playback after Exit or after exiting and reopening Level Check.
- Leave Level Check mode immediately on Exit, before waiting for the stop acknowledgement.
- Associate audition stops with a specific playback sequence and show session. The engine ignores stale receipts instead of stopping a newer playback of the same cue.
- Handle Exit during a pending audition start by stopping the acknowledged audition instance, without arming its timer.
- Arm the audition timer only after receiving a valid playback receipt; rejected starts do not schedule a stop.
- Use a dedicated audition command so older engines reject unsupported auditions rather than starting them without playback-instance protection.

Level Check entry remains silent. Auditions continue to use PROGRAM, not preview output.

### Fixed — online imports

- Explicitly initialize and validate yt-dlp for Spotify imports, removing the dependency on startup initialization or a previous YouTube import.

### Development and packaging — not new operator features

- Update candidate version metadata and displayed version to 2.8.2.
- Build the full native macOS app labeled `DonWells Cue 2.8.2 Dev`, inheriting the ordinary release identity, file/protocol associations, updater, profile, settings, and engine configuration. The Dev label no longer selects a separate runtime or fresh profile.
- Remove the earlier development-only home/cache/temp/profile redirection and repository-location requirement. Launching this build uses the normal app storage and can modify the same settings and shows; it is not a safe-copy sandbox.
- Keep build commands and their caches inside the clone, using the isolated command wrapper. This is build-time separation only, not a packaged-runtime restriction.
- Use local ad-hoc signing without notarization or signing-account credentials; this remains different from a publicly signed release.
- Add a local FFmpeg build adaptation for workspace paths containing spaces.
- Add focused technician-workflow, playback-instance, and isolation regressions; update existing checks for the changed interfaces.
- Retire the synthetic-show review launcher as an acceptance path.

### Validation and release status

- Full isolated native candidate built successfully.
- Technician regressions, headless engine runtime tests, client checks, and typechecking passed for the implemented changes. These are prerequisites, not product acceptance.
- Full native acceptance with safely copied user-made shows and their media is still pending. No claim of live-show readiness, measured performance improvement, or completed real-show usability validation is made.
- Playback-instance protection is not a guarantee of timed stopping during connection loss or a missing acknowledgement.
- Unreleased local candidate; not a published update.

### Not included in this update

- The check-hub redesign and localization-loading rewrite from the earlier `dwcue-streamlined` experiment are not part of this candidate.
- Existing 2.8.1 video/HDMI, picture-framing, thumbnail, elapsed-time, and other upstream improvements are inherited baseline functionality, not new 2.8.2 work.

## Historical releases — reconstructed summaries

The entries below summarize original release notes stored at their release tags and are traceable through the [Git change index](docs/release-notes/git-history.md). They are historical descriptions, not new validation or work done for 2.8.2. Original notes retain their hardware/testing caveats. Publication dates are not inferred from commit dates.

## 2.8.1

Comparison: `v2.8.0..v2.8.1`. [Original release notes](docs/release-notes/v2.8.1.md).

### Added and changed

- macOS HDMI signal-format selection, including 1080p59.94, explicit 60.00 Hz and supported legacy NTSC choices; checks on reconnect and temporary-mode restoration reporting on close. Receiver lock still depends on the hardware chain.
- Picture framing inside a fixed canvas, proportional cropping, and matching the output window.
- Video thumbnails and frame selection for thumbnails, cue images, or standby; F fullscreen shortcut.
- A green Loop button on playing playlist rows in place of their Stop button. Stopping remains available from the active-cue card, QuickPlay tile, or Stop All.
- Larger elapsed time beside Now Playing; `/` and `?` locators for the live cue and Up Next.
- Live sample-peak indication above 0 dBFS instead of file-peak alarms; output limiter retained.
- Immediate English labels while translations load, and updated operator documentation.

## 2.8.0

Comparison: `v2.7.1..v2.8.0`. [Original release notes and validation limits](docs/release-notes/v2.8.0.md).

### Added and changed

- One metered/faded Main path for the chosen Program output, with automatic lost-output recovery.
- Picture sync compensation for delayed video chains, cue preloading and revised audio/video synchronization.
- Confirmation before switching shows during playback; restored MIDI-controller availability.
- Lower operator-window redraw and waveform-request load; recovery for unresponsive engine and crashed windows.

### Fixed

- Audio clicks and gaps around loops, restarts, fades, pause/resume and cue transitions; LTC generation and compressed-media playback issues.
- GO/Up Next behavior across loops, groups, overlapping cues and repeated starts; Keep Music Going and timed custom actions.
- Video/still handoffs, last-frame holding, audio-only cues interrupting video, and video-output recovery.
- Slow-drive imports, duplicate copies, linked media missing from exported projects, and cancelled Windows conversions.
- Remote transport ordering around Stop All, settings disturbing playback, unsaved-edit recovery, backup restore and durable saves.
- Stale playback indications, trim countdowns, group durations and disconnected meters.

These are grouped highlights, not an exhaustive replacement for the original notes. Those notes explicitly distinguish tested changes from later fixes checked only by tests, and list outstanding hardware/Windows checks.

## 2.7.1

Comparison: `v2.7.0..v2.7.1`. [Original release notes](docs/release-notes/v2.7.1.md).

### Changed and fixed

- Select output and capture displays fresh each launch rather than retaining stale screen assignments.
- Fix single-screen fullscreen output closing unexpectedly; restore output to its assigned display when it returns.
- Make QuickPlay Restart retrigger sound and picture from the In point; retain Ignore behavior.
- Widen the attached QuickPlay panel for key labels and adjust playlist space accordingly.

Show-file compatibility with 2.7.0 is retained. The original notes require updating remote engines and flag real-projector reconnect and Windows validation as outstanding.

## 2.7.0

Comparison: `v2.6.24..v2.7.0`. [Original release notes and upgrade cautions](docs/release-notes/v2.7.0.md).

### Added and changed

- Red live / green next indicators, hazard-striped Stop controls, countdown colors, List Left, Find Cue and cue locators.
- Row-level gain adjustments and notes; consistent Show/Edit geometry, larger interface controls and sleep prevention while running shows.
- Full QuickPlay properties, per-pass Cue to Continue and revised tile layouts.
- Pre-show checks, save-time backups with restore, PDF cue sheets and guarded media cleanup.
- Single-assigned-display video handling, unsupported-video conversion, automatic idle video checking and saved captures.
- Startup recovery and smaller packaging; download conversion tools on first use.

### Compatibility and removals

- QuickPlay storage changed: older 2.6 versions do not display 2.7 QuickPlays even though their data is retained. Read the original upgrade instructions before sharing shows across versions.
- Remote QuickPlay slot route changed from `/api/transport/cart/<slot>/play` to `/api/transport/quickplay/<slot>/play`.
- MIDI-file, tracker-module and game-console-music playback removed; MIDI controllers are separate and unaffected by that removal.
- Windows server desktop shortcut and the old periodic backup timer retired.

## Earlier tagged history: 2.5.15–2.6.24

See the [version-by-version Git change index](docs/release-notes/git-history.md). It covers all 36 locally available tags through 2.8.1, with 35 tag-to-tag ranges and commit links, including merges. Older entries remain explicitly labeled commit history rather than unverified operator-facing claims.

The earliest available tag, 2.5.15, is an anchor only: no preceding tag is available to establish its release delta. Missing version numbers are not silently filled in or assigned invented release notes.
