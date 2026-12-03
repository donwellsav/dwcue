# DonWells Cue

The current application source is **2.8.4**, building on the restored 2.8.2 source with display/fullscreen recovery, Windows audio/file handling and bundled media tools, and importer/archive repairs. Version 2.8.3 is intentionally skipped. See the [2.8.4 release notes](docs/release-notes/v2.8.4.md) and the [Operator’s Manual](docs/operators-manual.pdf). Read the first section of the [2.7.0 release notes](docs/release-notes/v2.7.0.md) before updating from 2.6 a machine that shares shows with others. The package manifests, not a folder name or an old handoff, identify the source version.

**Enter** sets Up Next and **Space** runs it after the engine confirms the target. **Q** toggles QuickPlays and **Shift+Q** toggles the detached window. The number row triggers slots **1–10**, and holding **Shift** triggers **11–20**. **S** opens Settings, **Shift+S** opens Properties, and **V** toggles Video Output. The [workplan](docs/superpowers/plans/2026-11-03-live-show-reliability.md) records software verification and the deferred line-level audio and 1080p HDMI checks.

**DonWells Cue is a free, open-source app for playing back audio and video in live shows.** If you run sound for theatre, conferences, houses of worship, AV installs, or any live event, DonWells Cue lets you line up your music, sound effects and stings ahead of time and fire them off reliably on the night — from a laptop, a touchscreen, or even a separate stage-side machine you control over the network.

You build a **show** as a list of cues plus a grid of one-touch buttons, then trigger them with a click, a tap, a keyboard shortcut, or a MIDI controller. DonWells Cue handles the fades, the transitions between tracks, and keeps a close eye on your levels so nothing clips or distorts.

This is the active DonWells Cue repository. Build targets are configured for **Windows x64, macOS Intel (x64), macOS Apple Silicon (arm64), and Linux x64**. Published macOS packages are Developer ID signed, notarized, and package-validated.

> The current source version is **v2.8.4**. Match the installed About version to the release notes before rehearsal. Source tests and CI package validation do not certify your venue's display, audio interface or operating-system setup.

> **Operating a show?** Use the [operator manual (PDF)](docs/operators-manual.pdf) or its [Markdown source](docs/operators-manual.md). Those instructions track the current source. The client and server READMEs linked later are developer references, not show-day instructions.

Current-source desktop builds also bundle the English manual offline: open **Help → Operator Manual (English)**, the welcome-screen manual button, or **Settings → Help**. The separate reader has document search, clickable contents and chapter bookmarks, page thumbnails, zoom, and native PDF print/download controls.

![DonWells Cue showing the playlist, QuickPlays grid, and output metering](docs/manual-assets/edit-workspace.png)

The screenshots in this README are representative captures and may lag the newest UI; treat the running app as the source of truth. The standalone website keeps its own copied screenshot set.

---

## What you can do with it

- **🎵 Build a cue list** — arrange audio into a playlist with nested groups. Set volume, In/Out points, fades, ducking, and what happens when a cue finishes: stop, **Play Next**, loop, or jump to another cue.
- **⚡ Fire QuickPlays** — use a configurable grid for stings, SFX, announcements, walk-on music and beds. In Edit and Show Mode, fire a cue from its Play button, keyboard shortcut, or MIDI mapping. In the current source, 1–9 and 0 default to slots 1–10 and Shift+1 through Shift+0 default to slots 11–20. A playing tile shows Stop and the remaining time. Drop media or copy a playlist cue into the bank in Edit Mode. The bank can detach, and the primary window verifies and persists detached edits.
- **🔎 Prepare cues precisely** — imports preserve source level and timing. Properties provides a detailed peak/RMS waveform, separate program and Preview playheads, click-to-seek, editable In/Out and Start Next markers, transport controls, explicit Trim Silence, loudness normalization, and attenuation-only peak reduction.
- **🎧 Preview safely** — assign a monitor output and audition a cue away from the program bus. The lower Preview panel supports transport, seeking, quick Set In/Out, saving trim, Start Next markers, and Set As Next.
- **📺 Show Mode** — switch to a simplified playback view for the actual performance: the same layout at the same size, with the editing controls taken out. Preview remains available as the lighter-weight way to inspect and prepare a cue during a show.
- **⏭ Smooth transitions** — automatic advance, crossfades, and radio-style "Start Next" segue markers with an on-screen countdown. **Cue to Continue** is a one-play runtime override: it never changes the saved end behaviour, and Stop or replay cancels it. On a QuickPlay it is a toggle on the tile that hands over to Up Next when the QuickPlay finishes; a QuickPlay can also be saved with **End Behavior → Play Next**. **Set As Next** changes only after the server accepts the UUID (or an explicit clear), and GO consumes that target only after playback is accepted. Rejected or not-yet-loaded targets remain ready for retry, and repeated identical inputs are coalesced.
- **🔊 Sounds great, stays safe** — pick an **Output Target** for your show (Broadcast / EBU R128, Streaming, Radio, Netflix / OTT, or Live console), explicitly normalize cues to a chosen loudness, and use peak reduction and the adjustable true-peak limiter as safety ceilings. Safe cues are never raised to those ceilings.
- **📊 See your levels** — real-time metering at every stage (per-cue, per-channel and master), shown in LUFS, dBFS, true-peak or RMS.
- **🎚 Choose show outputs** — configure program and Preview devices in Settings, then choose an output device (and LTC routing when needed) per cue in Properties. The server exposes a richer multi-device routing API, but the current client does not mount its Routing Matrix component as an operator screen.
- **🎬 Timecode** — send SMPTE LTC timecode from a cue to keep lighting, video or other systems in sync.
- **🎞 Play video cues** — H.264/HEVC media shows a picture on a dedicated fullscreen output (projector, LED wall, confidence monitor) while the audio plays through the normal engine path and mixer.
- **📥 Bring in audio easily** — Windows x64 packages bundle FFmpeg and FFprobe for local media import and conversion without a first-run tool download. Other platforms retain the verified-download/system-tool fallback. Drop local files onto the playlist or use **Import Media** to select files and folders in the lower panel. Review the selection, copy or link the files, and optionally import a folder as a group. You can also download from YouTube or review and import selected Spotify tracks.
- **🎹 Trigger it your way** — click, tap, keyboard hotkeys (with an on-screen shortcuts bar, shown by default), MIDI controllers, or automation over the network (HTTP / WebSocket).
- **🔠 Read it your size** — scale the interface text and the QuickPlay cell text independently from Settings → User Interface; the video output window is never scaled.
- **🌍 Speak your language** — choose any of the app's **21 languages** from Settings → User Interface, including full right-to-left support for Arabic, Persian and Urdu.
- **🖥 Run it remotely** — operate a stage-side machine wired to your sound gear from a separate show laptop over the local network, with automatic discovery so you don't have to type in IP addresses. (v1 keeps the app same-machine only by default: the remote-server options are hidden until you enable **Show network/server options** in Server Settings or on the welcome screen.)

> **Sequencing contract (current source):** **Play First** starts the selected first-child path. **Play All** preflights the exact selected subtree and starts nothing unless every selected descendant is ready; Stop All and Panic remain available while loading fails. A group owns the descendants it starts, including nested groups, and runs its authored End Behavior exactly once after natural completion. Manual stop, external retrigger or cancellation prevents that group-end action. A group's default End Behavior remains **Nothing**.
>
> Audio Start Behaviors now execute: **Play Next** is structural (the next sibling), while **Play Item** and **Play Index** resolve their authored targets. Start Behavior never consumes the operator's global **Play Next** target. At natural audio end, End Behavior **Play Next** may use that operator target; timed **Start Next at Marker** / **Start Next At** / **Fade Out at Marker** continue to support overlaps.

---

## Video output

Video cues are ordinary audio cues whose media file also carries a picture (including H.264 and HEVC, with automatic H.264 conversion for other supported sources such as ProRes). The audio track plays through the normal engine, mixer, fades and metering; the picture renders in a separate **Video Output** window designed to sit fullscreen on the machine's video output (HDMI → switcher → projector). Video cues show a thumbnail in the playlist.

- **Open it for each session** from the toolbar **Video Output** button or Project Settings → **Video Output**. The app always launches with Video Output closed and no display assigned: screens are chosen fresh each time the app starts.
- **Identify the physical screens** before assigning one: click **Identify displays** to show a large number, OS display name and resolution on every connected screen for five seconds. You can choose the display while the output is closed. If no independent display is assigned, DonWells Cue opens a normal preview window rather than taking over the control screen with fullscreen black.
- **Picture framing** — 16:9 Full HD is the default. **Settings → Video Output** offers common HD, UHD, projector, stage and signage sizes, plus custom dimensions. Choose a fixed canvas or match the output window, fit the entire picture or fill with cropping, and scale the centered frame. On macOS, choose a supported HDMI resolution and rate in **Advanced signal settings**. The default is 1080p59.94. On other platforms, set timing in the operating system.
- **Output display, Canvas, and Scaling** expand in the lower panel. The playlist and **GO** stay available. **Escape** runs Stop All even if you changed its shortcut. Use **Apply framing** to save the Canvas and Scaling changes.
- **Recover from the output itself** by right-clicking it. The context menu can show the test card or **Exit Video Output**. An assigned Windows audience output stays fullscreen; assigned Mac output uses a borderless window covering only its display. Neither offers a fullscreen toggle. Preview windows can toggle fullscreen, and Linux retains fullscreen controls. On Windows, **Alt+F4** also closes only the Video Output window. **Esc** is Stop All: on an assigned display the picture stays full screen, and only the single-screen preview window leaves fullscreen. Closing it disarms the output for the rest of the session until you open it again.
- **Keep using shortcuts** even if the Video Output window owns keyboard focus. DonWells Cue forwards application and QuickPlay shortcuts to the control window while preserving operating-system and native app shortcuts such as Windows Alt+F4 and the normal Ctrl/Cmd file commands.
- **Standby stills** — press **G** to capture Video Output as the show’s standby picture or **Shift+G** to save a cue picture. Choose another capture source in **Settings → Video Output** when needed. An audio-only cue uses its own picture or the standby picture.
- **In sync with audio** — the picture follows the native engine clock, including file-absolute paused seeks, loops, and authored Out points. It freezes when native progress stops and resumes only with fresh progress; it does not free-run through an audio stall.
- **Silent videos** — a video file with no audio track still plays: the engine runs a silent transport of the container's duration so the cue advances, auto-follows and reports progress exactly like an audible cue.
- **Grouped cues and QuickPlays** — nested video/image cues and QuickPlay-only video are supported; video uses the same media resolution as native audio. Reopening the output restores the most recently fired program source, not arbitrary cue-list order.
- **Visible failures** — unsupported or undecodable video tracks produce an error in the control window and do not leave a misleading picture on the audience output. A healthy replacement source clears the error.
- **Display loss and reconnect** — an assigned audience output must not migrate onto the control screen. When its display disappears, Windows/Linux close the audience window and macOS hides it while keeping reconnect recovery armed. A uniquely identified returning display can be restored even when its OS numeric ID changes; an ambiguous or unavailable match stays unassigned. Explicitly closing the output is different: it disarms recovery until you open it again. Delayed placement/fullscreen callbacks recheck the current display and owner instead of acting on stale geometry.
- **Cue handoffs and recovery** — cancelled play attempts cannot mark a later cue as failed, background cues retain their current native position, and a crashed or hung output renderer stays under a native black cover with its reason shown in the control window and restarts automatically. Repeated failures back off; **Restart Output** remains available to the operator. [Video reliability checks and limits](docs/video-playback-reliability.md).
- **Audio output recovery** — a stalled callback clock produces an operator warning. **Retry now** restarts that device in place, preserving its identity, routes, and loaded cues. Request acceptance is not success: the warning clears only after the matching restart receives a real callback. A failed attempt remains retryable.
- **Diagnostic test cards** — Project Settings → Video Output offers the DonWells Cue signature card, Simple/SMPTE/ARIB/HDR/SDI/Single bars, Grid, Ramp, Name, AV Sync, DeGhost and LED Wall. These reproduce [Alteka Kards](https://github.com/Alteka/Kards) geometry, levels and diagnostic motion with DonWells Cue branding; their card-specific controls include colours, levels, grids, ramps, masks, logos and LED dimensions. Settings stay on this machine rather than modifying the project.
- **Native AV Sync** — the original bundled 24, 25, 29.97, 30, 50, 59.94, 60, 100 and 120 FPS clips use the existing native decoder, loop, mixer and selected PA output. Their picture uses the same muted, native-clocked video element as Program playback. **Stop All** stops the diagnostic even when no project cue is active; switch the test card off and on to restart it. Switching away, closing the output, relaunching or quitting must unload the transient diagnostic without adding or editing project cues. If native removal fails, the app keeps the diagnostic ownership/error visible and cancels exit or relaunch so cleanup can be retried. **Close Client Only** removes the client-owned diagnostic but deliberately leaves the detached Program server and its normal show state running. Preferences persist, but the output and test card remain disarmed on app launch.

---

## Download and install

Download the latest installer from the [release page](https://github.com/donwellsav/dwcue/releases). The release workflow produces:

| Platform | What to download |
|----------|------------------|
| **Windows** | `DonWells-Cue-Setup-x.y.z.exe` (installer, 64-bit) |
| **macOS — Apple Silicon** (M1/M2/M3 and newer) | `DonWells-Cue-x.y.z-arm64.dmg` or `.zip` |
| **macOS — Intel** (x86_64 Macs supported by macOS 13.3+) | `DonWells-Cue-x.y.z-x64.dmg` or `.zip` |
| **Linux x86_64** (glibc 2.43 or newer) | `DonWells-Cue-x.y.z-x86_64.AppImage`, `.deb`, or `.rpm` |

The macOS release is native per architecture: the `arm64` package is for Apple Silicon and the `x64` package is for Intel. Both bundle a matching native `dwcue-server`; neither package relies on Rosetta or a machine-local server.

Each desktop package bundles the Electron client and `dwcue-server`, so a normal single-machine build launches its own local server without manual network setup.

### Install with one command (macOS)

```sh
curl -fsSL https://dwcue.com/install.sh | bash
```

The script detects Apple Silicon vs Intel, downloads the latest release, installs into `/Applications` (or `~/Applications` without admin rights), and opens the app. It is the same mechanism rustup, Deno, and Homebrew's own installer use. Re-run it to update to the latest release.

### Install with Homebrew (macOS)

Apple Silicon and Intel Macs can also install from the project's Homebrew tap:

```sh
brew install donwellsav/tap/donwells-cue
```

This installs the same DMG published on the release page (matching your Mac's architecture), and `brew upgrade` picks up new versions (the tap's cask is regenerated by the release workflow).

### First launch on macOS

macOS artifacts are signed with a Developer ID certificate and notarized by Apple (see [SIGNING.md](SIGNING.md)), so Gatekeeper approves the app on first launch — download the DMG, drag **DonWells Cue** to Applications, and open it. No warning, no extra steps.

### First launch on Windows ("Windows protected your PC")

No public Windows artifact is currently claimed as Authenticode signed. If you distribute an unsigned local build, Windows may show a blue **"Windows protected your PC"** dialog the first time it runs. See [SIGNING.md](SIGNING.md) for the repository's signing configuration.

To run it:

1. Click **More info** on the warning dialog.
2. Click the **Run anyway** button that appears, then continue the installation normally.

If your browser blocked the download instead, choose **Keep** to save the installer first.

---

## Getting started

DonWells Cue writes native show documents as `.dwcue` files and portable exports as `.dwcuepack` archives.

1. Install the [latest release](https://github.com/donwellsav/dwcue/releases/latest), or build DonWells Cue from source, and launch it.
2. Choose **New Show**, enter its name, use **Choose…** to select the read-only Location, and create it — DonWells Cue writes `<show name>.dwcue` and a `media/` sub-folder there.
3. In **Project Settings**, choose the program output, Output Target, and—if you need private auditioning—the Preview output.
4. Drop audio or video files onto the playlist, or use **Import Media → Choose files…** or **Choose folder…**. On a local engine, both choices open in the lower panel. Review the batch before choosing **Import selected**.
5. Open a cue's **Properties** to set markers, fades, normalization, volume, ducking, its output device, and Start/End Behaviors. Rehearse group and cross-group sequencing before show day.
6. Drag frequently used playlist cues into QuickPlay cells for one-touch playback. The copy leaves the playlist cue unchanged.
7. Audition on the Preview output, set the named **Play Next** cue, and verify the program and monitor meters.
8. If the show uses video, open Project Settings → **Video Output**, click **Identify displays**, assign the projector/switcher display, then manually open the output and verify the test card.
9. Switch on **Show Mode** for the live performance.

With a remote engine, open **Import Media → From This Computer** and drop files or one folder in the lower panel. You can paste files there if your clipboard supplies them. After upload, review the selection and choose **Import selected**.

Use **File → Open Project** for a `.dwcue` show and **File → Import Project…** for a `.dwcuepack` archive. Each archive must contain exactly one `.dwcue` at its root. The app refuses upstream LivePlay `.liveplay` and `.lpa` files. Previously converted `.dwcue` shows open as native projects.

For remote archives, select **From This Computer** to drop a `.dwcuepack` into the lower panel. In **File → Export Project…**, **Download Here** saves to the controller's Downloads folder by default. Drop a different destination folder into that panel if needed. Progress stays in the dock and **Escape** runs Stop All.

The file browsers remember the last successfully visited folder separately for each server and picker purpose. Use the Favorites sidebar to add, revisit, or remove frequent folders. If the configured starting location is available, a missing remembered folder falls back there with a notice. Failed navigation clears the selection and disables Open. Native desktop choosers also remember their last selected folder by purpose.

In the current source, New Show, Open Project, Open Recent, direct `.dwcue` opens, Quit, and Unsaved Changes use the lower panel. The playlist, GO, and Stop All stay available while you fill in the form, browse, or decide. Escape runs Stop All and leaves the panel open. While an existing show loads, the playlist stays visible and cue starts wait for the controller to finish opening the show.

Once the playlist is ready, the status area below it shows background audio loading and unavailable files. Select **Review Repairs** there to inspect or save a repaired show in the lower panel. You can still fire ready cues with **GO**, and **Escape** runs Stop All while either status or review is visible.

The Cue Image picker in **Properties → Basic Info** and the Standby Image picker in **Settings → Video Output** also use the lower panel. Escape runs Stop All while you browse.

In **Settings → Video Output**, drop or paste Test Card logos and masks. Each has a preview and a **Clear** button. Escape runs Stop All while an image loads.

Open a Test Card or Time Left color swatch to choose a preset or enter a hex color. Both color editors stay in Settings.

Click the current **Test Card Type**, **Start Behavior**, or **End Behavior** to show the choices in the lower panel. The playlist and **GO** remain available. **Escape** runs Stop All while the choices are open, even if you changed the Stop All shortcut.

**Backup music group** in Playback Behaviour and **Continue with** in group Properties also expand their choices in place. Choose **Use show backup** to clear a group override. The playlist, **GO**, and **Stop All** stay available, including **Escape** while the choices are open.

In **Settings → Audio Routing**, the Audio, Preview and LTC device choices and Output Target open in the lower panel. **Group Level** in group Properties uses a fader with a dB readout for shared attenuation.

The cue’s **Output device** and **Ducking** choices open inside Properties. The playlist and **GO** stay usable, and **Escape** runs Stop All while either list is open.

In the main window a QuickPlay's gear (Edit Mode only) opens the same **Properties** panel as a playlist cue, with a QuickPlay column for retrigger, shortcut, and duck times. The detached window keeps a compact **QuickPlay Settings** panel that expands Playback, Retrigger, Ending, and Output choices inside the panel. **Escape** runs Stop All with a list open, and the detached settings header has a **Stop All** button. During reconnect, the detached window shows the notice below the tiles and **Stop All** in the window header. QuickPlay starts wait for show verification. If the engine has no show or a different show, restore or open it in the main window. The detached bank unlocks when it receives the fresh, verified show.

Video Capture, Test Card options, cue LTC frame rate, the file type filter, import options, and the remaining Settings choices also expand in place. Normalize and Reduce Peaks share one section, and MIDI reassignment stays in the MIDI panel. About opens below the welcome screen during startup.

In **Properties → Basic Info → Media**, use **Replace or relink media** beside **File** to pick and verify a replacement in the lower panel. Cancel or a failed file check leaves the original media assigned.

For a QuickPlay, click **+** in an empty slot or **Replace audio** in its settings to browse a single file in the lower panel. The panel uses the engine computer's folders. To import a file from the controller when the engine is on another computer, drop it directly on the slot.

In **Spotify**, **Choose Folder** opens the destination inside the panel. To use a new folder outside the show, drop it from Finder or File Explorer. **View → Change Accent Color** opens the current show's swatches in **Settings → User Interface**.

Full-document saves wait until all project cue pages have loaded; a failed, closed, or replaced load cannot authorize a partial save. A page failure leaves the loaded workspace visibly read-only with **Retry** and keeps Stop All available. Retry rejoins the server's current header/pages instead of reopening the old file, so live playhead state and unsaved server-accepted edits survive. Changing Autosave either on or off force-saves the current document and the new preference. Afterward, edits persist automatically while it is on; while it is off, later edits only mark the project dirty. The unsaved badge is shown only when Autosave is off and the project is dirty, so enabling Autosave hides the badge even if that forced save fails; the project nevertheless remains dirty. Save As is serialized by the server and publishes a complete snapshot atomically; failure leaves the existing file and current project path unchanged. The time-of-day clock uses the neutral text color, independently of the countdown's configured warning colors.

**Running on a separate machine?** Start the stage-side server with `dwcue-server --bind 0.0.0.0`. Set `LIVEPLAY_ACCESS_TOKEN` to at least 16 characters, or leave it unset/empty so the server generates a token and prints it once. A non-empty shorter value refuses startup. On the control laptop, open **Server Settings**, choose the discovered server or enter `http://<server-host>:4480`, and enter that token. See [Network ports](#network-ports) below for firewall details.

Every local and remote control request requires a token; only `GET /api/health` is public. The desktop app provisions its managed local token automatically through trusted Electron IPC rather than browser storage. If a dirty local project meets a changed server project after reconnect, choose **Use server project** to discard the local edits and adopt the server copy, or **Restore local project** to replace the server copy and keep the local state dirty.

Connection loss, show verification, and session recovery use the main window's lower panel. The last verified playlist stays visible for reference while cue starts wait. Stop All and Escape remain available, including when the Stop All shortcut is remapped.

---

## Change the app language

Open Project Settings → **User Interface** and choose **Language**. The same choices are available from the desktop **View → Language** menu; both controls stay synchronized.

DonWells Cue includes Arabic, Bengali, Chinese, English, French, German, Greek, Hindi, Italian, Japanese, Korean, Norwegian, Persian, Portuguese, Romanian, Russian, Albanian, Spanish, Swedish, Turkish and Urdu. The selection is saved on the current device and applies to the whole app rather than an individual project.

Arabic, Persian and Urdu automatically switch the interface to a right-to-left layout. If a translated string is unavailable, the app displays its English text instead of an untranslated key.

---

## For developers

Everything below is for people who want to build DonWells Cue from source, contribute, or understand how it works under the hood. Public installers are attached to [GitHub Releases](https://github.com/donwellsav/dwcue/releases).

### Repository identity and safeguards

This directory is the Git root of `donwellsav/dwcue`, not a container of active
version-named checkouts. The client and native server are in `client/` and
`server/`. The public website has a separate repository. Local `.archive/`
contains preserved older clones/work; it is ignored and is not the active repo.

```sh
npm run repo:setup          # once per new clone: install local Git safeguards
npm run repo:check          # read-only root, origin, branch, HEAD and versions
npm run test:repo-safety    # isolated local safeguard checks; no app build or CI
```

`repo:check` contacts no remote and does not update the Git index. It checks
this checkout's registered location, its one direct GitHub `origin`, the matching
root/client versions, and the installed hook/settings. These guards target the
canonical repository, not arbitrary forks. Remote-tracking refs are
cached local data; inspect GitHub or fetch explicitly when live remote state
matters. `repo:setup` refuses to replace an existing custom hooks path or active
hook without review. A deliberately relocated/copied registered checkout needs
its location reviewed rather than silently inheriting another checkout's identity.

The local settings require fast-forward-only pulls and disable automatic tag
following on pushes. The tracked pre-push hook rejects a wrong checkout/remote
and every direct update or deletion of `main`; publish changes on a feature
branch and use a PR. Local hooks are not an access-control boundary: GitHub's
`main` protection also requires a PR for administrators and blocks force pushes
and deletion. No second-person approval or new mandatory CI check is configured.
A server-related PR can still start the existing server CI; see its path filters.

Application source/version changes, Git pushes, PR merges, manual builds, release
publication and website deployment are distinct operations. A commit or version
change does not request a release. `docs/HANDOFF.md` and older plans are historical
notes, not live Git state, proof of completed verification or independent owner
instructions. Check the actual configuration and current authorization instead.

### How it's built

DonWells Cue uses a **decoupled client/server architecture**: a headless C++ audio engine (`dwcue-server`) handles all sound, while a cross-platform Electron desktop app drives it as a remote control. No audio ever plays in the desktop UI — it sends commands to the server and receives meters and state back.

Made with some help from Claude Sonnet 4.5, Claude Sonnet 4.6 and Claude Opus 4.8.

### Architecture in one diagram

```
+--------------------------------+   WebSocket (ws://host:4480/ws)   +-----------------------------------+
|  client/                       | <----- meters @ ~30 Hz ---------> |  server/  (dwcue-server)          |
|  Electron + Nuxt 4 + Vue 3     | <----- transport / route cmds --- |  C++20, miniaudio, Crow, TagLib   |
|                                |        REST  (http://host:4480)   |                                   |
|  - Playlist / QuickPlays / output controls | <----- list / load / waveform --> |  - AudioEngine (mixer + limiter)  |
|  - WaveformTrimmer             |                                   |  - ProjectState (.dwcue I/O)      |
|  - StereoMeter                 |                                   |  - ControlServer (REST + WS)      |
|                                |                                   |  - Metadata + waveform services   |
|  No audio plays in the         |                                   |                                   |
|  renderer process.             |                                   |  Win → WASAPI · Mac → CoreAudio   |
|                                |                                   |  Linux → ALSA / PulseAudio        |
+--------------------------------+                                   +-----------------------------------+
```

Client and server can run on **the same machine** (the desktop installer bundles both, spawns the server on `127.0.0.1:4480`, or by itself on a free port when another program already holds 4480, and supplies a per-generation managed token) or on **different machines** on a LAN — e.g. the show laptop driving a stage-side mini-PC that's wired to the actual sound interfaces.

For the deep architectural docs (mixer tiers, routing matrix, LTC, limiter, metering, network event lifecycle, project-file backwards compatibility), see [`server/README.md`](server/README.md).

The [audio playback reliability report](docs/audio-playback-reliability.md) records the import and live-event fixes, primary research sources, regression checks, and deployment limits.

### Network ports

A single-machine install talks to itself over `127.0.0.1` and needs nothing opened. When the client and server run on **different machines** on a LAN, make sure these ports are reachable through any firewalls in between:

| Port | Protocol | Used for |
|------|----------|----------|
| `4480` | TCP | Control surface — REST API + WebSocket (transport, project data, routing, live meters). |
| `4481` | UDP | LAN auto-discovery beacon (broadcast + multicast group `239.255.69.80`). Lets clients find servers without typing an IP. |

DonWells Cue does not open firewall ports automatically. If you deliberately run a remote server, allow `dwcue-server` on your trusted LAN for the ports above. The default local server remains bound to `127.0.0.1` and does not need a firewall exception.

Browser origins must match `LIVEPLAY_ALLOWED_ORIGINS` exactly. Source development allows `http://localhost:3000`; another loopback spelling is not implicitly trusted. The packaged Electron page's opaque `Origin: null` is accepted, but it still has to authenticate.

## Repository layout

```
dwcue/
├── client/         Electron + Nuxt 4 + Vue 3 desktop UI — see client/README.md
├── server/         C++20 audio engine + REST/WS control server — see server/README.md
├── scripts/        Cross-platform build orchestrator scripts — see scripts/README.md
├── docs/           Operator manual (PDF + Markdown source)
├── build/          Collected installer artefacts after `npm run build`
├── .github/workflows/
│   ├── build-release.yml   Manual builds; explicit publication input
│   ├── build-server.yml    Path-filtered standalone server matrix build
│   └── publish-website.yml Manual website publication
├── package.json    Monorepo root — orchestrator scripts only
├── LICENCE.txt     AGPL-3.0-only
└── README.md       This file
```

The root, client, server, and scripts READMEs are developer guides. For show preparation and operation, use the [operator manual](docs/operators-manual.pdf) ([source](docs/operators-manual.md)).

---

## Building from source

### Prerequisites

All platforms need:

| Tool | Minimum | Notes |
|------|---------|-------|
| Git | supports `git hook run --to-stdin` | for the local repository-safeguard tests |
| Node.js | 20 LTS | for the client + orchestrator scripts |
| CMake | 3.21   | for the server |
| C++20 toolchain | — | MSVC 2022 / Clang 15+ / GCC 12+ |
| [vcpkg](https://github.com/microsoft/vcpkg) | recent | `VCPKG_ROOT` env var must point at your checkout |
| Ninja | latest | strongly recommended (`brew install ninja`, `choco install ninja`, `apt install ninja-build`) |

Set the `VCPKG_ROOT` environment variable:

```pwsh
# Windows (PowerShell, persistent)
[Environment]::SetEnvironmentVariable("VCPKG_ROOT", "C:\dev\vcpkg", "User")
```

```sh
# macOS / Linux
export VCPKG_ROOT="$HOME/dev/vcpkg"
echo 'export VCPKG_ROOT="$HOME/dev/vcpkg"' >> ~/.zshrc
```

Then from a clean checkout:

```sh
git clone https://github.com/donwellsav/dwcue.git
cd dwcue
npm run repo:setup         # install this clone's Git safeguards
npm run repo:check         # confirm actual checkout/remote/version
npm install                # installs client deps via npm workspaces
npm run build              # builds server + client and collects installers into /build
```

`npm run build` runs the unified pipeline in [scripts/build-all.js](scripts/build-all.js):

1. Configures and builds the C++ server through CMake/vcpkg.
2. Runs `nuxt generate` and `electron-builder` in `client/`; the server binary is bundled inside the packaged desktop app.
3. Copies the installer artefacts (`.exe`, `.dmg`, `.AppImage`, `.deb`, `.rpm`) into `build/`.

Use `npm run build:clean` to wipe previous build outputs first (it preserves `vcpkg_installed/` so C++ deps don't get re-downloaded).

#### Platform-specific notes

##### Windows

- Install **Visual Studio 2022** with the *Desktop development with C++* workload (includes MSVC + Windows SDK).
- Install Node.js 20 LTS, CMake (≥ 3.21) and Ninja (e.g. `choco install nodejs cmake ninja`).
- Clone and bootstrap vcpkg:
  ```pwsh
  git clone https://github.com/microsoft/vcpkg C:\dev\vcpkg
  C:\dev\vcpkg\bootstrap-vcpkg.bat
  ```
- Set `VCPKG_ROOT` (see above), open a fresh PowerShell, `npm install`, then `npm run build`.
- Output: `client/dist-electron/DonWells-Cue-Setup-<version>.exe` (NSIS installer, x64), copied to `build/` by the root build.

##### macOS

- Install Xcode Command Line Tools (`xcode-select --install`).
- Install Homebrew deps: `brew install node cmake ninja nasm pkg-config`.
- Bootstrap vcpkg:
  ```sh
  git clone https://github.com/microsoft/vcpkg "$HOME/dev/vcpkg"
  "$HOME/dev/vcpkg"/bootstrap-vcpkg.sh
  ```
- Set `VCPKG_ROOT`, then `npm install && npm run build`.
- On an Apple Silicon host, set `DWCUE_MAC_ARCH=x64` to cross-build the Intel package; otherwise the root build selects the host architecture.
- Output on Apple Silicon: `build/DonWells-Cue-<version>-arm64.dmg` (and matching `.zip`). On Intel, the same command produces `...-x64.dmg` and `.zip`; the native server and Electron app are built for the same architecture.
- Developer ID signing and notarization require the credentials described in [SIGNING.md](SIGNING.md). Local packages remain intentionally ad-hoc signed and are not notarized.

##### Linux

- Install build tools and audio dev headers:
  ```sh
  sudo apt update
  sudo apt install -y build-essential cmake ninja-build pkg-config \
                      libasound2-dev libpulse-dev libjack-jackd2-dev libx11-dev
  ```
  (use the equivalent `dnf` / `pacman` packages on Fedora / Arch).
- Install Node.js 20 LTS via your distro or [nvm](https://github.com/nvm-sh/nvm).
- Bootstrap vcpkg as on macOS, set `VCPKG_ROOT`, then `npm install && npm run build`.
- Output: `build/DonWells-Cue-<version>-x86_64.AppImage`, `DonWells-Cue-<version>-amd64.deb`, `DonWells-Cue-<version>-x86_64.rpm`.

---

## Development workflow

From the monorepo root:

```sh
# One-time
npm install                      # installs client deps via npm workspaces

# Iterating on the server only
npm run server:build             # host-aware configure + rebuild
npm run server:run               # launch the compiled binary (forwards CLI args)

# Normal desktop loop — checks for a server binary, then runs Nuxt + Electron
npm run dev

# Client workspace loop — skips the server-existence check
npm run dev:client               # use only when a server binary is already built

# Windows-only explicit Visual Studio configure (normally unnecessary)
npm run server:configure

```

The default `npm run dev` calls [scripts/ensure-server.js](scripts/ensure-server.js), which is a no-op if either expected server binary already exists and otherwise configures + builds it. It does **not** detect newer C++ sources, so run `npm run server:build` after server changes. `npm run dev:client` directly launches the client workspace's `nuxt dev` + Electron pair and skips `ensure-server.js` entirely.

Bumping versions across the monorepo:

```sh
npm run bump -- patch        # 2.0.0 → 2.0.1
npm run bump -- minor        # 2.0.0 → 2.1.0
npm run bump -- major        # 2.0.0 → 3.0.0
npm run version -- 2.1.4     # set an explicit version
```

For deeper development notes:

- **Server internals** (mixer tiers, routing, LTC, project-file format, REST/WS surface): [`server/README.md`](server/README.md)
- **Client internals** (composables, IPC, Electron main process, localisation, MIDI/hotkeys): [`client/README.md`](client/README.md)
- **Build/utility scripts**: [`scripts/README.md`](scripts/README.md)
- **Public website**: maintained separately from this app repository.

---

## Releases & GitHub Actions

A release pipeline is configured in [`.github/workflows/build-release.yml`](.github/workflows/build-release.yml). Read the current package manifests for the source version. Find published artefacts and checksums on the release page.

### Triggering a release

The workflow starts **only by manual dispatch**. A push, a version bump, a tag
push or a PR merge does not start this pipeline and does not publish installers.
A manual run with the default `publish_release=false` builds and validates the
platform matrix without publishing a GitHub Release.

For a separately authorized release:

1. Prepare the intended app revision, matching root/client/server and lockfile versions, operator manual and `docs/release-notes/v<version>.md`. Use `npm run bump` or `npm run version` only when a version change is intended; check every versioned file afterwards.
2. Push the intended feature/release branch. Changes to `main` go through a PR; merging and releasing remain separate operations.
3. Manually dispatch `build-release.yml` at the exact intended branch/revision. The matrix builds Windows x64, macOS arm64, macOS x64 and Linux x64, including the native server and Electron client.
4. Only set `publish_release=true` when publication is explicitly intended. The release job targets the selected app commit. If `website_commit` is supplied, it additionally checks that a pre-existing matching `v<version>` tag points to that exact app commit. A validation-only build needs no release tag.
5. An optional `website_commit` selects an exact website-repository commit for publication after a successful app release. Leave it empty when no website deployment is intended; the separate website workflow is also manual.

Release jobs restore vcpkg binary archives by triplet and save them before running the native tests. Each native test has a three-minute limit.

Manual runs validate the full matrix by default, including packaged macOS and Windows smoke tests. Set `publish_release` to publish those installers. For a coordinated website update, first tag the exact app revision and pass the exact website revision as `website_commit`. The workflow checks the signed Mac packages and public installer URLs before publishing the site.

### Other workflows

- **[`build-server.yml`](.github/workflows/build-server.yml)** — builds the server alone on PRs and pushes that touch `server/**`. Cross-platform matrix; uploads `dwcue-server-<platform>` artefacts for download from the Actions UI. Useful for vetting server-only PRs without running the full release pipeline.
- **[`publish-website.yml`](.github/workflows/publish-website.yml)** — publishes one `dwcue-site` commit to dwcue.com without building the app: a single Linux job started by hand with the exact website commit and the published release tag. It runs the same steps as the last job of the release pipeline, for a site update after a release is already out.

---

## Contributing

Contributions of all sizes are welcome — bug fixes, new features, translations, documentation, screenshots, you name it.

1. **Fork** the repo and `git checkout -b feat/something` off `main`.
2. **Build it locally** following the steps above. For server changes, run `npm run server:build && npm run server:run -- --verbose`. For client changes, `npm run dev`.
3. **Review your change in the running app** using the controls and workflow it affects.
4. **Open a PR** to `main`. Server-related PRs start the existing path-filtered matrix; inspect its results for those changes. Repository protection requires a PR but does not add mandatory status contexts or another person's approval.

### Style

- **Server** (C++20): atomics for hot params on the audio thread, no exceptions inside the audio callback, RAII everywhere, header-per-class.
- **Client** (TypeScript): Vue 3 Composition API with `<script setup>`. All audio + project state goes through `useLiveplayServer()` — components don't talk to the server directly.
- **Commits**: short, prefer present-tense imperatives ("fix routing-matrix off-by-one"). Changelogs are generated from commit messages, so make them readable.

### Translations

DonWells Cue ships with 21 locale files at [`client/locales/`](client/locales/). To add a new language or fix existing translations:

1. Copy `en.json` to `<lang-code>.json` (e.g. `nl.json`).
2. Update the `_metadata` block (`code`, `name`, `nativeName`, `direction`).
3. Translate the values. Don't change keys; missing keys auto-fall-back to English at runtime.
4. Run `node scripts/sync-locale-keys.js` to ensure your new file has every key `en.json` has.
5. The locale is picked up automatically in Project Settings → **User Interface** and **View → Language** — no code changes are needed.

For right-to-left languages, set `"direction": "rtl"` in `_metadata` and verify the layout in-app.

### Reporting bugs

File issues at [github.com/donwellsav/dwcue/issues](https://github.com/donwellsav/dwcue/issues). Include OS, DonWells Cue version (visible in the About dialog), and a minimal repro.

---

## License

Don Wells is the sole contributor to DonWells Cue, a modified fork of [LivePlay](https://github.com/tdoukinitsas/liveplay) dating to July 2026. Original LivePlay software © Thomas Doukinitsas and contributors.

The source retains LivePlay's [contributor credits](client/assets/json/contributors.json) and [translation credits](client/locales).

[**AGPL-3.0-only**](LICENCE.txt). Third-party dependencies retain their own licences (miniaudio: public domain / MIT-0; Crow: BSD-3; TagLib: LGPL-2.1+; nlohmann/json: MIT).
