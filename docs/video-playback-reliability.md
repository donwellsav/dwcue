# Video cue handoffs and control reliability

## 2.8.4 display coverage and recovery

Current recovery behavior is in `8bad681` and `0680500`; `7dad493` synchronizes the 2.8.4 code/version baseline. Assigned Windows audience output stays fullscreen; assigned Mac output uses a borderless display-filling surface. Preview fullscreen and internal media framing remain separate controls. Coverage uses the assigned display's full bounds, not its work area.

Display removal immediately parks the Mac surface or destroys the Windows/Linux audience window while preserving reconnect intent. A unique returning-display match may have a new numeric OS ID; ambiguous matches stay unassigned. Delayed geometry/fullscreen/signal callbacks revalidate the current owner and display, so retired callbacks cannot act on a replacement. Deliberate output closure disables reconnect intent. Coverage correction is bounded and a failure remains visible in Settings.

`npm run test:recovery -- --build-dir .scratch/recovery-2.8.4/engine` runs the regression command. The release-preparation check passed 220 JavaScript/contracts and 14 device-free native groups through CTest on macOS arm64. Display tests use fake windows/displays/timers, including loss/reconnect, changed IDs, lookalike exclusions, stale callbacks and Mac signal ordering. They do not prove real Windows fullscreen/taskbar/mixed-DPI behavior, HDMI relock, acoustic sync or packaged offline conversion. The [2.8.4 release notes](release-notes/v2.8.4.md) and [operator manual](operators-manual.md) describe the current operator procedures and remaining checks.

The dated checkpoints below are historical evidence, not claims that every test was rerun for 2.8.4 or that hardware acceptance is complete. Physical display loss and system/GPU/downstream failures can expose the desktop: rehearse an independent venue black/standby path.

## 2.8.1 HDMI and framing

Cue uses the assigned external display's active HDMI timing when macOS exposes
it. The named broadcast presets check progressive/interlaced timing and
refresh rate. The 1080p59.94 and 1080p60.00 connection modes use distinct
clock rates and must match the active driver readback when it is available.
Closing output releases the temporary mode and warns when restoration is
unconfirmed. An unavailable setting keeps the last saved preference.

The fullscreen window owns display coverage. Canvas, fit or fill, and frame
size determine the image inside it. The locked audience fullscreen behavior
and the preview fullscreen toggle share this framing.

The automated checks and the isolated macOS launch cover app behavior.
Measuring timing on the cable and verifying recovery after a physical
reconnect require a receiver or test instrument.

## Earlier video reliability work

**4 November software checkpoint:** `2f372c2` added native loader and driver containment and ordered managed-engine recovery. The earlier ten-minute muted mixed-video soak at `153a1a7` passed 481 SD/1080p rounds. The [workplan](superpowers/plans/2026-11-03-live-show-reliability.md) records software results, open routing and storage work, and deferred physical acceptance.

Initial investigation: 2026-11-03 against the working tree based on `82505580ccb6ae86ccb71e28264b6d4436641419`. The reported pattern was that a standalone video usually worked, while playing video before or after audio/another video caused freezing, loss of control, and apparent crashes. Existing audio/import/Spotify changes were retained.

The 3 November source was checkpointed in `2ea5984` and `a9a86a3` (package metadata 2.6.17). The later T20/T21/T26–T29 repairs ship with v2.6.18. A failure keeps the audience window under a black cover, **Restart Output** remains operator-controlled, and picture health follows decoded presentation and native-clock progress. Unrelated metadata, cue and Preview events leave the current picture's position alone. Physical HDMI and the cause of the earlier full-app frame drops remain open.

**13 November software checkpoint:** `33baacf` centers the audience picture in a 16:9 frame. Chromium verified edge-to-edge 1080p video and proportionally fitted portrait clips and stills. The isolated Electron check captured just that frame from 16:9, 4:3, and ultrawide windows. The frame uses CSS layout and the existing decoder. Full-window native black coverage remains available during renderer recovery.

**Packaged review:** `3b69f60` adds operator-applied canvas presets, custom dimensions, and proportional frame scaling. The Apple Silicon bundle cold-opened the landscape sample with 23 cues ready. The decoded 1080p pattern reached all four edges and its center circle retained its proportions. An emulated 4:3 viewport kept the centered frame and black bars. The same output applied a custom canvas, wide stage and opt-in portrait framing, capped a 720p canvas on a Retina preview, retained the cap across reopen, and restored the Full HD default. These checks measure app rendering in software. The operating system owns HDMI timing and physical acceptance remains in T24.

**Pre-show video check.** A hidden Chromium renderer samples one video cue at a time at its In point, midpoint, and just before its Out point or media end. It uses the Cue server media route and reports results in the dock and on affected cues. All samples share the same eight-second per-cue budget. A timeout ends the scan to limit storage work. The check includes grouped cues and QuickPlays and cancels on transport activity, source replacement, or trim changes. These samples can detect a later decode failure. Failures between samples can still occur.

**14 November automatic video handoff:** `dc8db4f` keeps a copy of the outgoing frame until Chromium submits the incoming frame. Clock updates wait for an in-flight seek. A delayed first frame reports a warning after three seconds and can still take over when ready. The Chromium regression delays the incoming media by 3.3 seconds and verifies recovery. Three packaged macOS runs played the same 32-second film into the same 15-second color test. Before the repair the output recordings contained approximately 208, 17 and 17 ms of black. Afterward none of the 1,576 captured frames were black, and the second cue started at about 32 seconds each time. This is a recording of the macOS Video Output window. Physical output and the separate report of a picture staying black for the entire cue remain unverified.

## Confirmed failure paths

| Failure | Evidence | Repair |
| --- | --- | --- |
| A cue could stay black after failures to load its metadata. | The output received a start for a cue missing from its project copy. Once its limited lookup attempts failed, the engine could advance the cue without showing picture. | Retry with a delay of 300 ms to 2.4 seconds while that cue owns the picture. Report the pending lookup in the operator status area. Resume picture at the current native playhead. Stop All, cue retirement, project switch, and disconnect cancel cue-scoped recovery. |
| An intentional cue change was reported as video failure. | The real Chromium check captured `Video playback could not start` during an ordinary handoff. Deferred controller checks also reproduced a permanently latched failure when returning to the same video. | Invalidate old play attempts on pause/cleanup, fence promise callbacks by attempt generation, and wait for the current media's readiness before playing. |
| A background video restarted at an old timestamp. | Video A at 2 s, newer audio B, then A's native meter at 9 s: stopping B previously sought A back to 2 s. | Update every retained on-air cue's native position, including while another program cue owns the picture. |
| A newly cued item drove the preceding video's picture while its document was loading. | A at 6 s, unknown B pending a refetch, then B's meter at 0.5 s: A remained visible and was chased to B's position. | Pause and clear the old projection until the newest cue's metadata resolves. |
| Confidence readbacks overlapped and outlived their output window. | Three timer ticks produced three unresolved `capturePage()` requests; closing/recreating output still allowed old frames to publish. | Permit one capture in flight per window/timer generation and discard retired completions. A rejected capture releases the slot for the next tick. |
| A failed output renderer remained armed and appeared open without an error. | Simulated `render-process-gone(crashed,139)` previously produced no status update and left the window/session active. | Preserve reason/exit code, retain the audience window under a native black cover, and restore control-window access. An explicit **Restart Output** replaces the failed renderer; the cover remains until the replacement view is ready. |
| Retired output lifecycle events could clean up a replacement's resources. | Delayed close/load/crash callbacks could release the new capture timer, power ownership or diagnostic connection. | Detach an output's owned resources before destruction; identity-fence subsequent callbacks. Normal cue changes do not move focus. |
| **Identify displays** hid the operator app from the macOS Dock. | The installed Electron version reproduced the Dock change as soon as the label windows were created. | Keep the numbered overlays without changing the app's macOS process type. [Electron's macOS implementation](https://github.com/electron/electron/blob/v42.8.0/shell/browser/native_window_mac.mm#L1330-L1347). |
| Slow video downloads blocked control networking. | A paused whole-file reader delayed an already-connected WebSocket's command acknowledgment for more than 2 s. The installed Crow transport uses synchronous writes for both general and static-file responses. | Repair and verification are recorded with the native transport patch described below. |

Video Output uses the project identity in a playback snapshot to clear the previous engine’s Stop All boundary. Project lookups keep the usual 30-second request budget and can still be canceled when a cue or connection retires.

Independent review also reproduced a meter/stop-edge ordering bug: a Stopped background video could become the fallback before its `cue_state` edge arrived. Stopped normal cues are now removed before selection, including during device-health loss; removing the displayed cue immediately selects the remaining picture or clears to idle. Diagnostic transport retains its separate behavior.

Auditioning the same playlist item as the on-air cue could suppress or remove its Program picture. The video controller now excludes Preview by its separate engine cue ID. The controller regression covers automatic follow while Preview is active, a Preview restart while Program is playing, and a reconnect snapshot with both instances.

## Native response transport

`server/cmake/CrowAsyncHttp.cmake` applies `server/patches/crow-async-http.patch` to build-local copies of Crow 1.3.2's connection, parser and response headers. The original dependency tree is untouched. Original and patched SHA-256 values are checked; an unsupported version, skipped patch or unexpected output fails configuration. The copied umbrella header ensures the compiler uses one consistent set of types. The upstream BSD license is retained in `server/patches/crow.LICENSE`.

General response bodies remain connection-owned until asynchronous completion. Static media uses one connection-owned 16 KiB chunk buffer. Reading another request waits for the prior write, including a second request already present in the same TCP read buffer. The existing HTTP parser stops at each complete request and exposes its consumed-byte count; no new framing parser, per-request thread or networking library was added. Early route responses, HEAD lengths and `100 Continue` retain valid framing. Existing authentication, MIME types and bounded byte-range behavior remain in the same endpoint.

The slow-reader regression holds an actual native-server media socket without consuming its body and checks an existing WebSocket's transport acknowledgment. A separate health request could be accepted by another worker and miss the stall. Whole-file starvation was reproduced on this host; its 16 MiB ranged response fit the local socket buffers, so range-specific starvation was established by the shared write path rather than a failing timing assertion. Both paths pass after the asynchronous repair.

## Why these changes fit the failure

Chromium's `play()` returns a promise that can reject when a later pause or source load interrupts it. This is expected during cue handoffs and must not become a terminal error for the next playback attempt. The application's fix uses attempt ownership rather than a retry timer. [Chrome's explanation and reproduction](https://developer.chrome.com/blog/play-request-was-interrupted/).

Electron exposes asynchronous capture promises and renderer-loss details. Captures need bounded ownership, and renderer loss needs visible recovery. These changes reuse the existing status shape and window controls; no new IPC surface or automatic show restart was added. [Electron capture API](https://www.electronjs.org/docs/latest/api/web-contents#contentscapturepagerect-opts), [renderer-loss event](https://www.electronjs.org/docs/latest/api/web-contents#event-render-process-gone).

The installed Crow response writer blocks while writing to a client socket. Reducing a response's range window limits allocation but does not change that blocking behavior. Asynchronous socket writes require response buffers to remain owned until completion and queued requests to wait before reusing those buffers. The native fix is restricted to that shared transport boundary. [Crow response implementation](https://github.com/CrowCpp/Crow/blob/master/include/crow/http_connection.h), [Asio asynchronous write contract](https://think-async.com/Asio/asio-1.30.2/doc/asio/reference/async_write/overload1.html).

## Evidence boundary

The controller failures and network-control stall were reproduced. An OS/GPU/codec process crash from the user's actual show was not reproduced: no matching current Electron crash report was found, and older server EPIPE/connection-reset messages alone do not establish a crash. The later T20 check also exercises an actual disposable Electron renderer crash and busy loop, verifying the retained cover and explicit restart; this is software evidence rather than a physical audience-display test. No speculative GPU switch, hardware acceleration disable, codec substitution, or unresponsive timeout was introduced.

Physical HDMI/display hotplug, HEVC/hardware decoding, sustained large-show playback, Windows/Linux execution and a newly packaged installer still require deployment testing. Filesystem reads remain synchronous, so a stalled disk or network-mounted file can still delay its I/O worker; the transport fix addresses socket backpressure. These changes remain local and have not been installed or published.
