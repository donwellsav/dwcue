# Historical Git change index

Reconstructed from local release tags. This is a commit index, not a newly verified account of product behavior. Commit subjects are historical author descriptions; they can include fixes later revised or reverted. See the main [changelog](../../CHANGELOG.md) for operator-facing summaries and the original release notes for historical qualifications.

Ranges compare consecutive **available** tags, not assumed consecutive releases. Missing version numbers are not proof that no release existed. Dates are deliberately omitted: commit dates do not establish publication dates. Merge commits are included so merge-only changes are not silently excluded. No history was rewritten.

Earliest available tag: `v2.5.15` (`eff871736e7dcb59d4fed3be01cff3a0964575db`). No earlier tag is available to define its release delta.

## 2.8.1

Range: `v2.8.0..v2.8.1`. Tag commit: `076cb0e1675f60ee30c01abe2338ed25e05ed20d`.

17 commits (including merges). Net source comparison: `git diff v2.8.0 v2.8.1`.

- [`568fbcae08`](https://github.com/donwellsav/dwcue/commit/568fbcae0853e25c94d18626032412578e71c61d) — Merge 2.8.0 release \[skip ci\]
- [`4b120d5dab`](https://github.com/donwellsav/dwcue/commit/4b120d5dab5b6aaf63c20a78c40027d989c38940) — Handoff for other agents: AGENTS.md, docs/HANDOFF.md, the full-load check
- [`37da5e147f`](https://github.com/donwellsav/dwcue/commit/37da5e147f61d20f56bda9dd9e7833abf4d3587b) — Replace playlist Stop with Loop and remove file-peak alarms
- [`ad96d4710c`](https://github.com/donwellsav/dwcue/commit/ad96d4710ccc4ab7137f6c39ef026bda6356ce1e) — Put larger elapsed time on the active cue title line
- [`c2458ccc81`](https://github.com/donwellsav/dwcue/commit/c2458ccc81dd6c63df6199a78648107f77b7894a) — Add clip thumbnails, playlist locators and fullscreen shortcut
- [`8b3b0980c8`](https://github.com/donwellsav/dwcue/commit/8b3b0980c8a9ebb65167da4ff01cea70cfde514a) — Select and verify exact Mac HDMI output timings
- [`ba573ee959`](https://github.com/donwellsav/dwcue/commit/ba573ee959cf0176db13338a29407fd895347b8c) — Keep the last verified Mac HDMI mode and release it on Close
- [`bf9957ba26`](https://github.com/donwellsav/dwcue/commit/bf9957ba2626a912d826d689c1cae312eba09c76) — Use the exact HDMI connection timing when Quartz hides 1080p59.94
- [`2b2c502be9`](https://github.com/donwellsav/dwcue/commit/2b2c502be9b1797e626f61548036d2284392788b) — Recheck the assigned HDMI output when Electron sees it return
- [`ab3ac373d9`](https://github.com/donwellsav/dwcue/commit/ab3ac373d96110da74233eb6fc0cc507e7e367f2) — Retry HDMI mode discovery and restore an owned link after a desktop change
- [`7887de8e60`](https://github.com/donwellsav/dwcue/commit/7887de8e6055f8904cdf74252aa64997c79259ac) — Unify Video Output window coverage and picture framing controls
- [`d831de773e`](https://github.com/donwellsav/dwcue/commit/d831de773e5b7c12fe4c2f0982fc898293fe62ea) — Confirm broadcast formats against the active HDMI link
- [`2d725e131e`](https://github.com/donwellsav/dwcue/commit/2d725e131e07cb280f6cb4e68665d531e447bc75) — Set release version to 2.8.1
- [`6efde5376e`](https://github.com/donwellsav/dwcue/commit/6efde5376eb5f0a802552367257b6b19c339d5c4) — Render English labels while translations load
- [`a263c1abe1`](https://github.com/donwellsav/dwcue/commit/a263c1abe1624c0e32c0372c7acb3e6c17eb7d47) — Translate picture framing and test card controls in all locales
- [`b2ff02f90b`](https://github.com/donwellsav/dwcue/commit/b2ff02f90b97ab9c908cf3e1ff84743809523dc7) — Keep fixed video canvas drafts in their persisted form
- [`076cb0e167`](https://github.com/donwellsav/dwcue/commit/076cb0e1675f60ee30c01abe2338ed25e05ed20d) — Update the 2.8.1 operator manual and release documentation

## 2.8.0

Range: `v2.7.1..v2.8.0`. Tag commit: `dfb3cc7d95f29f207498f1ecefbb018780c85e76`.

123 commits (including merges). Net source comparison: `git diff v2.7.1 v2.8.0`.

- [`afe9113790`](https://github.com/donwellsav/dwcue/commit/afe91137907006b2202235d0271662c2b52dc0d9) — Release DonWells Cue 2.7.1 \[skip ci\]
- [`daa1dc0266`](https://github.com/donwellsav/dwcue/commit/daa1dc0266919412da848a4414cf5ef58f0ad686) — Record 2.7.1 publication \[skip ci\]
- [`c9ca22c25f`](https://github.com/donwellsav/dwcue/commit/c9ca22c25fa0d51fcb64118e9fe13a441d5100e7) — MIDI controllers work again: allow the permission name Chromium asks for
- [`f83f2fde1d`](https://github.com/donwellsav/dwcue/commit/f83f2fde1d248c6828c6c2a2208c0f7ca0676e5c) — Soak test and benchmarks for the packaged macOS app
- [`9bdca36103`](https://github.com/donwellsav/dwcue/commit/9bdca361038ec1c324fc6dc4f12e9f0c74dcaa0c) — Program has one audio path: Main, on the output chosen in Settings
- [`216ea9a806`](https://github.com/donwellsav/dwcue/commit/216ea9a806b7e90254db03aaeacba25780a2f589) — Merge refactor/program-through-main
- [`df28c50a3e`](https://github.com/donwellsav/dwcue/commit/df28c50a3eafee7bc98ecab7736f5e351e13d66e) — Merge fix/midi-permission
- [`2abb6ba836`](https://github.com/donwellsav/dwcue/commit/2abb6ba836bb54c9146b03df56e09346241ff7fb) — Merge perf/soak-baseline
- [`9613371b0f`](https://github.com/donwellsav/dwcue/commit/9613371b0f512abc5f66bb7369f4204c17eb249f) — A settings save that keeps the output opens nothing
- [`1aa100bea3`](https://github.com/donwellsav/dwcue/commit/1aa100bea376f7f4b9b19b4a904645b128963558) — Merge refactor/program-through-main
- [`6e91bfd7fc`](https://github.com/donwellsav/dwcue/commit/6e91bfd7fcb62ef445c9402d4aeec78f1e324ec5) — A chosen output stays put when the computer's default output changes
- [`c512dcfa25`](https://github.com/donwellsav/dwcue/commit/c512dcfa25ab0a729baa730a9898ed87f38e2f57) — Merge refactor/program-through-main
- [`36c74835c1`](https://github.com/donwellsav/dwcue/commit/36c74835c195a2807fb77ad3ecf48fd0aa3d5767) — Soak baseline report for 2.7.1 on macOS
- [`d3b23ba62c`](https://github.com/donwellsav/dwcue/commit/d3b23ba62c48d3324c435da4bc59d91255338b96) — Merge perf/soak-baseline
- [`89c2005744`](https://github.com/donwellsav/dwcue/commit/89c2005744f21c211151c82fe978de34dd837f30) — Merge perf/soak-baseline
- [`eedda8dd5b`](https://github.com/donwellsav/dwcue/commit/eedda8dd5b90b2090c197bd9948e9b62ddbe761c) — Soak test: guard and probe for Program on Main
- [`87013ff925`](https://github.com/donwellsav/dwcue/commit/87013ff9258f04d2373f851e946e3acfa6934da7) — Update checks only at launch: no hourly build poll
- [`f811ed9ff2`](https://github.com/donwellsav/dwcue/commit/f811ed9ff2dbd0010b743cf410ae86ac49918e27) — Merge fix/no-timed-update-check
- [`4f380993f8`](https://github.com/donwellsav/dwcue/commit/4f380993f8b9b652f270f21f0724f7e506d22018) — Remove the output preview thumbnail
- [`13b309cc34`](https://github.com/donwellsav/dwcue/commit/13b309cc340266b15dfc2028fb676833829a27c1) — Video keeps step with the audio without constant speed changes
- [`8254ccf042`](https://github.com/donwellsav/dwcue/commit/8254ccf042b10d3094ca6a3502f3003dee5d518e) — Merge fix/video-steady
- [`38c49047ec`](https://github.com/donwellsav/dwcue/commit/38c49047ec2d65e7ce2c7f3615853be3ba352c72) — Soak test: a video check that plays one cue through
- [`2c42579777`](https://github.com/donwellsav/dwcue/commit/2c4257977773b16020bb07ba8e0a549a1590172c) — Merge perf/soak-baseline
- [`871b7e03a6`](https://github.com/donwellsav/dwcue/commit/871b7e03a675d3cfb704d3c6db874ef22731edb9) — Video starts in step with the sound and stays there
- [`459eccad7d`](https://github.com/donwellsav/dwcue/commit/459eccad7d776c49262e7183ac5dafb2a984d3ea) — Soak video check: several starts, timed on screen
- [`dbc7bd5362`](https://github.com/donwellsav/dwcue/commit/dbc7bd5362ef2b947ccbd57d94936bc83fbddc56) — Merge fix/video-steady
- [`7e80017640`](https://github.com/donwellsav/dwcue/commit/7e800176400c360bcd8ec59c0cb51b1852642574) — Merge perf/soak-baseline
- [`11e4d810e7`](https://github.com/donwellsav/dwcue/commit/11e4d810e7e1e9ec8cac82a42043dce8794e6ac0) — Audio: seamless resampled loops, no stop click, no dead air at file end
- [`8f86b5b245`](https://github.com/donwellsav/dwcue/commit/8f86b5b245cef5700b488a7ae771507fe2f3874b) — Merge fix/audio-clicks
- [`097619f9be`](https://github.com/donwellsav/dwcue/commit/097619f9beb2ec0b65ad4c590fadc06d51362273) — Audio: pause, resume and re-GO during a fade ramp instead of clicking
- [`2bfe65a9d1`](https://github.com/donwellsav/dwcue/commit/2bfe65a9d1be9dbfcc8d46882cc8df48ea766913) — Merge fix/audio-clicks
- [`70b86bf7c8`](https://github.com/donwellsav/dwcue/commit/70b86bf7c8e541555c587b80ff057da81ec3397b) — GO no longer logs a stop for every cue that was never playing
- [`c4e6cd8d15`](https://github.com/donwellsav/dwcue/commit/c4e6cd8d1546ebe11c59e2917b0b3aab73824226) — Merge fix/audio-clicks
- [`b2612b6082`](https://github.com/donwellsav/dwcue/commit/b2612b60827680483426f40e2a7f6519c56dc9d9) — Audio: restarting a playing cue ramps out and back in
- [`aecbfcfc10`](https://github.com/donwellsav/dwcue/commit/aecbfcfc10d9c064d7f93940380e58853b8121e9) — Merge fix/audio-clicks
- [`00e2fb0c2c`](https://github.com/donwellsav/dwcue/commit/00e2fb0c2ced6aea72dab0f9df5d2bf4e475f52f) — Audio: arming Cue to Continue keeps playing without a hole
- [`ad01794f18`](https://github.com/donwellsav/dwcue/commit/ad01794f182d3bb265e8631b2ed0a06f97ab0cd6) — Merge fix/audio-clicks
- [`0ec87b5cea`](https://github.com/donwellsav/dwcue/commit/0ec87b5cea86b9f5d07a28d285feea6c6a02d28d) — Audio: faders, mute and solo change level smoothly
- [`52ee476722`](https://github.com/donwellsav/dwcue/commit/52ee476722b823d4f65d884a6f0bc542272c7b3c) — Merge fix/audio-clicks
- [`7c3a7d12af`](https://github.com/donwellsav/dwcue/commit/7c3a7d12af1f48dc88f7e3b5fa77715fe94350be) — Merge perf/soak-baseline
- [`b8896f8a9b`](https://github.com/donwellsav/dwcue/commit/b8896f8a9b55769d6e3d159add7e1cc6098fccbc) — Soak video check: output underruns and read-ahead misses per start
- [`2fd37ea1bc`](https://github.com/donwellsav/dwcue/commit/2fd37ea1bce70b6eb311a8c48108e59137358646) — Autosave writes the show without rebuilding it when nothing changed
- [`41000f451b`](https://github.com/donwellsav/dwcue/commit/41000f451b1becdbad4816e88b18dbfd0f1b58b8) — Stop All stops cues even when no output is running
- [`176791007a`](https://github.com/donwellsav/dwcue/commit/176791007afdfdfac56e7b5ac2afd3f6d77c08b4) — A lost output comes back by itself
- [`b1fb55ea6b`](https://github.com/donwellsav/dwcue/commit/b1fb55ea6ba972f3c4dacf20c850f4859b0b50c7) — Video: no freeze on fades or resume; jumps land on time; ends and errors
- [`be0328199f`](https://github.com/donwellsav/dwcue/commit/be0328199f9ca925a2dfa5d04e401f7c5c2824c7) — Audio: trimming a playing cue's out point keeps playing without a hole
- [`e6e834b821`](https://github.com/donwellsav/dwcue/commit/e6e834b82198e247a987aef4e5eec2472af5f48b) — Audio: a quarter second decoded ahead; video cues skip the picture data
- [`d00a51106f`](https://github.com/donwellsav/dwcue/commit/d00a51106f4b25bb450a40de929421b8be014fb0) — macOS: the audio render thread runs with real-time priority
- [`c38d69aee4`](https://github.com/donwellsav/dwcue/commit/c38d69aee48aab28afbf07d7b7c83a5d0d70b99d) — The device list is rebuilt every 5 s, not every second
- [`8a34f0a20c`](https://github.com/donwellsav/dwcue/commit/8a34f0a20c045973bb25e40bb49f9ad81e42c556) — Operator window: no full re-render or group rebuild on every meter frame
- [`cc044839de`](https://github.com/donwellsav/dwcue/commit/cc044839de2ae944be16f35015cf53621c1862cd) — Video: the next video cue waits ready, and media starts sooner
- [`589236ef7e`](https://github.com/donwellsav/dwcue/commit/589236ef7ee303b5be3138c6d3a8ec84a63ba646) — Merge perf/soak-baseline
- [`11cf2e865f`](https://github.com/donwellsav/dwcue/commit/11cf2e865f19a9fec7850eb9e3d29288998cef91) — Soak video check: --then-cue times a cut from one video cue to another
- [`5d88f54419`](https://github.com/donwellsav/dwcue/commit/5d88f5441951273e4dc78e99529194e8a385b485) — Stills cut without a flash of standby
- [`19a1bc13f1`](https://github.com/donwellsav/dwcue/commit/19a1bc13f1ce06fb6449c3cb353d44bd56f8c847) — macOS: a screen that drops out comes back live, not to seconds of black
- [`ff9a1d9b76`](https://github.com/donwellsav/dwcue/commit/ff9a1d9b7687a4737de0518f1c8416b207accce1) — Tests: a lost Mac output is kept hidden; elsewhere it still closes
- [`c5701bd231`](https://github.com/donwellsav/dwcue/commit/c5701bd23169558b909fc4c5d785a97d33156428) — First open: waveform requests paced, analysis at background priority
- [`da892b24ff`](https://github.com/donwellsav/dwcue/commit/da892b24ffa3b4ca36094daa612807afaf2ecaec) — Picture sync: run the picture ahead of the sound for a delaying video chain
- [`e7f3fb093a`](https://github.com/donwellsav/dwcue/commit/e7f3fb093a44f09c94e91752f613d52eeba34e58) — Soak video check: --picture-offset runs the check with Picture sync set
- [`7e6b24d835`](https://github.com/donwellsav/dwcue/commit/7e6b24d835d95e9735744418ef6495a514099d95) — Merge perf/soak-baseline
- [`38734a2c21`](https://github.com/donwellsav/dwcue/commit/38734a2c2196d89a6eb9863da70ddfbff2b5c7d9) — Version 2.8.0, with release notes written for operators
- [`c1254b1bae`](https://github.com/donwellsav/dwcue/commit/c1254b1baec142a563b3da81150e8e5720745bad) — Manual: version 2.8.0, and two pictures retaken from the 2.8.0 build
- [`ccc871b95d`](https://github.com/donwellsav/dwcue/commit/ccc871b95d6a94a08bff25399a261a1e7a1b01da) — Engine: self-recovery leaves an output with no native stream alone
- [`3073567faf`](https://github.com/donwellsav/dwcue/commit/3073567faff736862119eb5fdb6a16664252fec9) — Restart of a playing cue: ramp in from the flush, and its wait is no miss
- [`2c035dc066`](https://github.com/donwellsav/dwcue/commit/2c035dc066ecbdf2db91eecc485dc590fb34c72e) — Test: held video reads never delay a control request
- [`5fdfba4ecc`](https://github.com/donwellsav/dwcue/commit/5fdfba4ecce561aae76999e072e0a82043e1e4ce) — Video Output: seven fixes from the review of the 2.8.0 picture changes
- [`345c382124`](https://github.com/donwellsav/dwcue/commit/345c382124c0dab8baeea2cb32cead31ac58c64c) — Cue jumps: a stop or stalled storage ends them, ramps turn round smoothly
- [`4f589c1614`](https://github.com/donwellsav/dwcue/commit/4f589c161441e6c647ad8d30b148d7f3d1a27562) — Outputs: opening one never fails while another is being retried
- [`a835acac5e`](https://github.com/donwellsav/dwcue/commit/a835acac5ef14dfb4535a79dcaf4bfa3a3fe2bff) — Release notes: the review fixes, and that the packaged app predates them
- [`914a89444c`](https://github.com/donwellsav/dwcue/commit/914a89444cf2917a792705a7590a35758f7f75e5) — Check: output list matching follows the identity each output keeps
- [`0f818c3c13`](https://github.com/donwellsav/dwcue/commit/0f818c3c131e9b8088a0544c63a288ed6518bd21) — Show control: MIDI always on, sliders keep GO, detached QuickPlays pass GO
- [`7557fd286f`](https://github.com/donwellsav/dwcue/commit/7557fd286fed333580f9dc3c3ff43747abd2c0b9) — Show resilience: no false reconnect lock, retried checks, crash reload, lost-output warning
- [`bfc242ad8a`](https://github.com/donwellsav/dwcue/commit/bfc242ad8aa21979b9adbc6b445071ade1de9a02) — Play Next: the next cue starts when the cue before it has really finished
- [`7987dc28cb`](https://github.com/donwellsav/dwcue/commit/7987dc28cb345cc0f75aae4207fb2042de48ed9e) — Engine: a duck released while stopped, and one damaged frame, no longer linger
- [`a5b83d61a3`](https://github.com/donwellsav/dwcue/commit/a5b83d61a3c4f592cabcdc7d2a51a7083428127d) — Ask before another show replaces one that is playing
- [`8c0c051b1d`](https://github.com/donwellsav/dwcue/commit/8c0c051b1db25fbc00b4c6a85af83eb6f64dcfe4) — Engine: a GO stuck on storage holds only itself, and never starts late
- [`6b1b3f2130`](https://github.com/donwellsav/dwcue/commit/6b1b3f21301f2427b952e9431596e5966263c2dd) — Watch the engine during a show: a silent connection is lost, a dead engine restarts
- [`e284c7f1b1`](https://github.com/donwellsav/dwcue/commit/e284c7f1b1adf835e9f38bbfc92bab9019f8aed1) — LTC: timecode no longer breaks several times a second, and its polarity bit is right
- [`77127918dd`](https://github.com/donwellsav/dwcue/commit/77127918dd0f7252b49488dece1d5c578d08ae7c) — Other outputs play on when the main output resets, instead of cutting out
- [`7b30f3d962`](https://github.com/donwellsav/dwcue/commit/7b30f3d962ab10f87d97be656d5fdc1c84d5ea81) — An output that bounces right after a reset comes back on a fresh queue
- [`6964568e58`](https://github.com/donwellsav/dwcue/commit/6964568e584588ae5285748733c769d447be713b) — Clock failover waits out an output's own callback period
- [`bd33f5da26`](https://github.com/donwellsav/dwcue/commit/bd33f5da2627a0050ee3e038c7f403a68e2d5beb) — Release notes and manual: the fixes from the later reviews
- [`506b8ae62d`](https://github.com/donwellsav/dwcue/commit/506b8ae62d1bac36df20c3864bb87b309ce1f008) — Engine: clients hear when a playing cue is retired, and when Up Next empties
- [`8736614ae6`](https://github.com/donwellsav/dwcue/commit/8736614ae6b76a8b5f68c9f67629751dd2f79a25) — On screen: the playing state, countdowns, group bars and meters follow the engine
- [`bbc798d6e8`](https://github.com/donwellsav/dwcue/commit/bbc798d6e816cfd9266b80a908d31bcf2bb9b7dc) — Sequencer: groups end where they should, and a deleted Up Next is cleared
- [`f1b2908c87`](https://github.com/donwellsav/dwcue/commit/f1b2908c87d778a799f2f7a1c36457da87ce21e5) — Sequencer: GO follows the cue fired last, re-firing a playing cue keeps its automation
- [`0291a031c2`](https://github.com/donwellsav/dwcue/commit/0291a031c272ff97f2b5d4193667ef99adbe8a68) — Release notes: sequencing and on-screen fixes from the later reviews
- [`50e1d1b8f4`](https://github.com/donwellsav/dwcue/commit/50e1d1b8f4dae1420c3f66563d794f856ff7efe0) — GO moves on while a loop plays
- [`69c7f69d72`](https://github.com/donwellsav/dwcue/commit/69c7f69d72dd6ee871da297caed4dabf4db294cd) — Remote control and saving: a second press keeps the start under way, unsaved edits survive a reload
- [`e32d8d1027`](https://github.com/donwellsav/dwcue/commit/e32d8d1027960e989815a0198fd0b54b03f8a4ae) — Release notes: remote control and saving fixes
- [`ce9685c106`](https://github.com/donwellsav/dwcue/commit/ce9685c106bdb416e10b0e46b538af859287e647) — Import and video: no double copies, the output restarts by itself, a first GO waits out the device list
- [`0527790a9a`](https://github.com/donwellsav/dwcue/commit/0527790a9a42881cdd56c7974c41a96d86e55b99) — Release notes and manual: import, video and output-open fixes; Video Output restarts by itself
- [`3e4cf3774f`](https://github.com/donwellsav/dwcue/commit/3e4cf3774f9c15b638e84c8b8927c2b75706f064) — Video Output: a sound cue started over a playing video leaves the video on screen
- [`e6357095cd`](https://github.com/donwellsav/dwcue/commit/e6357095cda515935dad3bfbe593f761d52ceca5) — Settings: a preview or LTC output saved unchanged is not applied again
- [`652d171713`](https://github.com/donwellsav/dwcue/commit/652d171713a1a5fb3ecda36c164b0e4da0fa7fb9) — Remote limiter switch is saved with the show
- [`56be8b39b2`](https://github.com/donwellsav/dwcue/commit/56be8b39b23265adfaf31b93797d392b4f5da7d8) — Limiter: switching it off brings the level up over 20 ms, not in one click
- [`e86b9bc060`](https://github.com/donwellsav/dwcue/commit/e86b9bc0604d6e45089329c5186ee4c0209a8efd) — Backup restore keeps unsaved edits in its undo backup
- [`29e87ad917`](https://github.com/donwellsav/dwcue/commit/29e87ad917ddb9325d1d7fab8643af5d6590ed4e) — Backup restore: the restoring window takes the restored show
- [`f16bedbeb1`](https://github.com/donwellsav/dwcue/commit/f16bedbeb1ac7e1f269eabd2586a714e0f580919) — Backup restore writes the show file through to the disk, as a save does
- [`a90314d495`](https://github.com/donwellsav/dwcue/commit/a90314d495f102d7c5e473e6df0ea6ad8379d1f2) — Backup list and restore carry the show's session
- [`7011f8cc78`](https://github.com/donwellsav/dwcue/commit/7011f8cc78240b70da71f23e89a4cf2f859752b3) — Release notes: settings, limiter and backup restore fixes
- [`8ccf68850e`](https://github.com/donwellsav/dwcue/commit/8ccf68850e9c4f782d46a10a8426ea5fb01135b5) — Export Project carries media linked from outside the show folder
- [`9e9c537058`](https://github.com/donwellsav/dwcue/commit/9e9c5370585b6f35249b4204fad31876b5d34af7) — Manual and release notes: Export Project carries linked media
- [`80a57db2f8`](https://github.com/donwellsav/dwcue/commit/80a57db2f849226f1e66612f45ea3fbf7ee9319d) — Video Output restart: a hang that never ends, a page that never gets ready, focus once
- [`8aa1430caf`](https://github.com/donwellsav/dwcue/commit/8aa1430caf75453265f65e8cc2ff8573510076eb) — Limiter: reset() clears a bypass ramp in progress
- [`0aea826ced`](https://github.com/donwellsav/dwcue/commit/0aea826ced23c3d6b0b1ee6aaae5eaf7dfadc835) — Windows: a save is not lost when the disk flush cannot open the file
- [`27b93f42fb`](https://github.com/donwellsav/dwcue/commit/27b93f42fb45b4c543c7fe06caf2d13657f1f82e) — Remote play routes say when Stop All came first
- [`c6e12cd163`](https://github.com/donwellsav/dwcue/commit/c6e12cd163d4e48b998bb5411e04fdfa776b6ed6) — Show header: the unsaved-changes check serialises the show outside the lock
- [`79384b6b40`](https://github.com/donwellsav/dwcue/commit/79384b6b400b47f5bc7605d37a98b31422a494d7) — An output plugged in a moment ago is found on its cue's first GO
- [`1c77ba12b9`](https://github.com/donwellsav/dwcue/commit/1c77ba12b956f186f1f3205ed83eefd3da87c91b) — Crashed window reload: one reload per crash, none once quitting
- [`1536f3520b`](https://github.com/donwellsav/dwcue/commit/1536f3520be1755e5d0131fafc2916f9b203bf1d) — Video Output: Cue to Continue ends with its pass when the stop comes by meters
- [`a4ebcad62f`](https://github.com/donwellsav/dwcue/commit/a4ebcad62f029bad33f4e2111119b4d534784e3c) — Video Output keeps retrying a failed picture while its cue is on air
- [`9188043ef0`](https://github.com/donwellsav/dwcue/commit/9188043ef0b3a952ce139dcf5ef1aebc23d486b4) — Backup restore gets two minutes, not the 30 s of an ordinary request
- [`b2caa33a9c`](https://github.com/donwellsav/dwcue/commit/b2caa33a9cc66190ca0cdd22be45645eb8bdff09) — Release notes: picture retries, a newly plugged output, remote Stop All answer
- [`8febcdb24a`](https://github.com/donwellsav/dwcue/commit/8febcdb24a16cb296e22b282bbf5f7d6789c4871) — Manual: 2.8.0 edition of 20 November 2026, from source b2caa33
- [`3673eb9c64`](https://github.com/donwellsav/dwcue/commit/3673eb9c64497eed4c6c9061f1a0ba5f5c7f0f84) — A jump waits up to 100 ms for its ramp out, so a restart on a slow output does not click
- [`5f1187f9c4`](https://github.com/donwellsav/dwcue/commit/5f1187f9c4287ed6a6bc69fab78d3514ad59fec1) — Runtime tests wait for the sequencer instead of fixed sleeps
- [`f6289e549b`](https://github.com/donwellsav/dwcue/commit/f6289e549b1d0180f2b0989a38033301f49e3962) — Release notes: restarts on slow-callback outputs no longer click
- [`da22a31667`](https://github.com/donwellsav/dwcue/commit/da22a31667aed962a556e81084e431a537a6d1c6) — Manual: 2.8.0 edition from source 5f1187f
- [`d64aae99d7`](https://github.com/donwellsav/dwcue/commit/d64aae99d7b7999c4733e80b85e066cfe213df5b) — Jump ramp-out wait matches the stuck-storage limit; its test retries a stalled machine
- [`c7405b84b0`](https://github.com/donwellsav/dwcue/commit/c7405b84b0cef8316beeb673070166f148bd3505) — Tests: Windows-safe file checks; the 20 ms restart timing test runs on request
- [`c20a150184`](https://github.com/donwellsav/dwcue/commit/c20a150184426ad084c69a9ff2eeac64e1603f6d) — Tests: two older runtime checks wait for the condition, not a fixed time
- [`dfb3cc7d95`](https://github.com/donwellsav/dwcue/commit/dfb3cc7d95f29f207498f1ecefbb018780c85e76) — Engine tests: condition waits sized for slow build machines

## 2.7.1

Range: `v2.7.0..v2.7.1`. Tag commit: `4573368f7421d9a1fb762d06a29bed93cd2b356d`.

15 commits (including merges). Net source comparison: `git diff v2.7.0 v2.7.1`.

- [`f1e852a932`](https://github.com/donwellsav/dwcue/commit/f1e852a93287124e207e5ab7774259a2b453d4eb) — Release DonWells Cue 2.7.0 \[skip ci\]
- [`cb66401b4e`](https://github.com/donwellsav/dwcue/commit/cb66401b4e442bb78751d9659903b97324a196b8) — Record 2.7.0 publication \[skip ci\]
- [`867e5fd59b`](https://github.com/donwellsav/dwcue/commit/867e5fd59b93c663c53e480b629e3a03c5c1c6fc) — Add a site-only publish workflow \[skip ci\]
- [`40170e508c`](https://github.com/donwellsav/dwcue/commit/40170e508c6b7604449685d0cf098fba1b93d28d) — Record the 2.7.0 website publication \[skip ci\]
- [`0478033b7b`](https://github.com/donwellsav/dwcue/commit/0478033b7bb850f5e683bd44cd0714e0743a7e47) — Video output: screens chosen fresh each launch; preview no longer closes on fullscreen
- [`9d0f8314fe`](https://github.com/donwellsav/dwcue/commit/9d0f8314fe006317bc037d362f6207b69018bab8) — QuickPlay Restart starts the QuickPlay over when pressed while it plays
- [`de60c2ff85`](https://github.com/donwellsav/dwcue/commit/de60c2ff853da359b144c141fca2108f9a90f18d) — QuickPlay key labels fit: the attached panel starts at 336 px
- [`7ae5b20623`](https://github.com/donwellsav/dwcue/commit/7ae5b206235bb98a532ac0d371246cc5c1696ff7) — Merge branch 'fix/video-output-fresh-screens'
- [`2a2ba94c53`](https://github.com/donwellsav/dwcue/commit/2a2ba94c53e6918cc8df0b69fac2ea23bcd74644) — Merge branch 'fix/quickplay-restart'
- [`93629ec9cc`](https://github.com/donwellsav/dwcue/commit/93629ec9cc9736c50161618e2b5949deff669866) — Merge branch 'fix/quickplay-key-chip'
- [`1892db59c7`](https://github.com/donwellsav/dwcue/commit/1892db59c7e0f9c48ece44c5f4eea925f4c28490) — Video output: a preview opened while its display was missing becomes the output when it returns
- [`c0c478e73e`](https://github.com/donwellsav/dwcue/commit/c0c478e73efee6ba21c9d1516d4b32b383cf31b1) — Merge branch 'fix/video-output-returning-display'
- [`63928c59be`](https://github.com/donwellsav/dwcue/commit/63928c59be8d0dbc7bfe9692c45b6eff44f012bc) — Playlist bar keeps its button labels beside the wider QuickPlay panel
- [`5f90fd093c`](https://github.com/donwellsav/dwcue/commit/5f90fd093c5991f60dffdfd7ed5537eef0764476) — Version 2.7.1, with release notes written for operators
- [`4573368f74`](https://github.com/donwellsav/dwcue/commit/4573368f7421d9a1fb762d06a29bed93cd2b356d) — Manual: version 2.7.1, and five pictures retaken from the 2.7.1 build

## 2.7.0

Range: `v2.6.24..v2.7.0`. Tag commit: `052b0f63361b211312e86bdec1ca72cb1a4c4215`.

43 commits (including merges). Net source comparison: `git diff v2.6.24 v2.7.0`.

- [`4b8fad4a4a`](https://github.com/donwellsav/dwcue/commit/4b8fad4a4a134bc84b92a93a45a69bd1cc4af378) — Record verified 2.6.24 publication \[skip ci\]
- [`55d6509f9e`](https://github.com/donwellsav/dwcue/commit/55d6509f9e754b6b3d71c7e2302912458243512e) — Give QuickPlays the full Properties panel and a Cue to Continue toggle
- [`c93e003e60`](https://github.com/donwellsav/dwcue/commit/c93e003e60bc705b4f79d52a2dfcc947e123ed64) — Keep the video output covering its display on Windows
- [`ee41bad434`](https://github.com/donwellsav/dwcue/commit/ee41bad4346bd35738d89ddb06d01d2605440929) — Recover the local server from stale locks, a busy port and a hung engine
- [`6684177bcf`](https://github.com/donwellsav/dwcue/commit/6684177bcf9b911cd823f6e504c0e591e4c97f67) — Slim the installer, guard the release build, and finish the import and language work
- [`acda36f2a6`](https://github.com/donwellsav/dwcue/commit/acda36f2a6fafc9bd3e9b4fda4709182448cde5b) — Make the interface readable and touchable, and put level and notes on every row
- [`2234d13c3e`](https://github.com/donwellsav/dwcue/commit/2234d13c3efe621f0d7161c4d38f428e3d8ef247) — Give file browsers more room and make the playing cue unmistakable
- [`e93419da3a`](https://github.com/donwellsav/dwcue/commit/e93419da3a9529ee119bb8378d601591b5c3391c) — Make the row level control compact so titles get the room
- [`8abea57087`](https://github.com/donwellsav/dwcue/commit/8abea570873034c4e357c188c01e255cc7efd806) — Use up and down arrows for the row level in Show Mode, opened by tapping the level
- [`56578b12f6`](https://github.com/donwellsav/dwcue/commit/56578b12f65f3b766ffe1325e0c974ad51886cfa) — One compact row level control in both modes, stepping half a dB
- [`05bf976c2c`](https://github.com/donwellsav/dwcue/commit/05bf976c2ca6124562fc657a1feb6214d10ab9de) — Add a cue sheet PDF, levels on QuickPlay tiles, folding meters, and more room for titles
- [`86012a489a`](https://github.com/donwellsav/dwcue/commit/86012a489ae2ddeae18b9d9758942f5d3b04f0ca) — Print Chinese and Japanese text on the cue sheet
- [`6b785948c7`](https://github.com/donwellsav/dwcue/commit/6b785948c7bf4608669a91a8c8fc35518b3c8f8a) — Tally colours, striped Stop, show backups, keep-awake and a pre-show check
- [`73f6ef4f62`](https://github.com/donwellsav/dwcue/commit/73f6ef4f623c88bc928182d82444c01d22e490df) — Retire the engine's 10-minute backup timer
- [`f5d03d8c1b`](https://github.com/donwellsav/dwcue/commit/f5d03d8c1bd14ef6463ec031326957bc66050aa8) — Stop-light countdown, live/next shapes, List Left clock and a playlist search
- [`e4d0b37387`](https://github.com/donwellsav/dwcue/commit/e4d0b37387335eb892f899e09c6e96751522402f) — Two playlist locators: live and Up Next
- [`52b6ddda89`](https://github.com/donwellsav/dwcue/commit/52b6ddda897daa0536ec206900db98e0fd6efcfb) — Convert videos this machine cannot show, and check videos by itself
- [`914165b313`](https://github.com/donwellsav/dwcue/commit/914165b313b9eb8fb80cad2b0dca92c23fe71809) — Manual: production codecs are converted, not unsupported
- [`a6ae00d466`](https://github.com/donwellsav/dwcue/commit/a6ae00d466d0962f6de60f6b63bd4bb70e50628e) — Captures are saved with the show, say what they are for, and can be undone
- [`fdb167d832`](https://github.com/donwellsav/dwcue/commit/fdb167d83280ab77d6d02beea9f6729000c8077b) — A one-button top bar in Show Mode, and a clean-up for unused media
- [`01f21f7747`](https://github.com/donwellsav/dwcue/commit/01f21f7747b7e346bc64bdd5b89965747d85a6a0) — Readable countdown on the light theme, and the last two red Stop buttons striped
- [`e9b3772122`](https://github.com/donwellsav/dwcue/commit/e9b377212209556ae11eea24deaecfc718cd1fd4) — Level Check and Pre-show check move into Settings; every small Stop All is striped
- [`c3ea3db627`](https://github.com/donwellsav/dwcue/commit/c3ea3db6270e1272618b08a69d446f847797b222) — Manual: every screenshot retaken, and the checks described in their new place
- [`ac0650e367`](https://github.com/donwellsav/dwcue/commit/ac0650e367eb1a24ebae88edc3a1a9fe5ed50103) — Show Mode uses the Edit Mode sizes; it only takes the editing out
- [`e0927c0049`](https://github.com/donwellsav/dwcue/commit/e0927c00490a7f08f00eab2985fb55cecd31a0f6) — Manual: Show Mode described as Edit Mode without the editing, five pictures retaken
- [`0b36f65ceb`](https://github.com/donwellsav/dwcue/commit/0b36f65cebe7201ba21697140afe84255da9ac28) — One-line rows at every width; QuickPlays default to 10 attached and 20 detached
- [`6bf56e674d`](https://github.com/donwellsav/dwcue/commit/6bf56e674d03a935c9757177663ae3e131581fb9) — Manual: one-line rows and the QuickPlays defaults, three pictures retaken
- [`97dfa8b776`](https://github.com/donwellsav/dwcue/commit/97dfa8b776da3fcf07b12c131ae7782b131115fe) — Show Mode is pixel-identical to Edit Mode apart from removed controls; QuickPlay tile rebuilt
- [`c651180709`](https://github.com/donwellsav/dwcue/commit/c651180709e5f72d39f05d477aa21e8848464895) — Manual: both modes pictured at one window size, new QuickPlay tile, no Setup button
- [`1d043a6299`](https://github.com/donwellsav/dwcue/commit/1d043a62991a75054040e13492654c0aecb2523b) — Manual: rebuild the PDF (the Shift key written out; the font has no arrow glyph)
- [`10ef322e17`](https://github.com/donwellsav/dwcue/commit/10ef322e178667cca047d6b80734d3593ee280c1) — Two-line shortcut bar with every keyboard action; level number centred on QuickPlay tiles
- [`5e6475bd77`](https://github.com/donwellsav/dwcue/commit/5e6475bd7769855fd191f2eb17a202dfa22f6457) — Manual: two-line shortcut bar, three pictures retaken
- [`7179281af0`](https://github.com/donwellsav/dwcue/commit/7179281af07fded0e9d1906e09ffe64f2005f5b7) — QuickPlay number shown as a chip in the tile's own colour
- [`221b376d8a`](https://github.com/donwellsav/dwcue/commit/221b376d8a0aff89fd385e896167a01f690cd7c4) — Manual: QuickPlay number chips, three pictures retaken from the packaged build
- [`e7b00041b2`](https://github.com/donwellsav/dwcue/commit/e7b00041b20f6760d9e94f685b8e57b96ef78867) — Trim: unused wording, the full icon font, bundled screenshots and dead code
- [`a40558ce5e`](https://github.com/donwellsav/dwcue/commit/a40558ce5e7f8654596be03dbc8e1e5211aa0349) — A real both-modes layout test replaces twelve hand-written mode checks
- [`1e90852046`](https://github.com/donwellsav/dwcue/commit/1e90852046ba8e95fa80f45332f65a1d72392d3e) — Note the three names for QuickPlays where developers will read it
- [`a2163e0c1c`](https://github.com/donwellsav/dwcue/commit/a2163e0c1c5b9f5e0dd819f3cfae6f9f1c2b4108) — refactor: one name for QuickPlays in code, show files and engine messages
- [`f36565fc06`](https://github.com/donwellsav/dwcue/commit/f36565fc069dad0ed896cdc116e9120fa570bbee) — Video output keeps to the one display it was given
- [`2a0855a7ae`](https://github.com/donwellsav/dwcue/commit/2a0855a7aeda37a919c703361bd90ee45a92964a) — Manual PDF rebuilt for the video output and QuickPlay wording
- [`da2ae5e745`](https://github.com/donwellsav/dwcue/commit/da2ae5e745b35f9b5aa3e7129ba75f13f57c68b7) — Review fixes: keep QuickPlays from an older version, sturdier video conversion
- [`6a36f4e919`](https://github.com/donwellsav/dwcue/commit/6a36f4e919811b16d22ad71ecab31d3dbb166ea8) — Version 2.7.0, with release notes written for operators
- [`052b0f6336`](https://github.com/donwellsav/dwcue/commit/052b0f63361b211312e86bdec1ca72cb1a4c4215) — Manual: version 2.7.0, and the welcome picture retaken from the 2.7.0 build

## 2.6.24

Range: `v2.6.23..v2.6.24`. Tag commit: `fe46d34afe5d3b938d97b4add5d0aa654fb42ea5`.

93 commits (including merges). Net source comparison: `git diff v2.6.23 v2.6.24`.

- [`8b743a205d`](https://github.com/donwellsav/dwcue/commit/8b743a205dd9e7a75687c4344b39eb72b4cecdd7) — Fit docked controls and place panel tabs at the bottom
- [`039dedefd8`](https://github.com/donwellsav/dwcue/commit/039dedefd84a8750223e15a1a926480669bb63de) — Shuffle upcoming group cues during playback
- [`c812393ed7`](https://github.com/donwellsav/dwcue/commit/c812393ed78dd4a6e307b357d9ed0306aef608b9) — Give secondary audio outputs room for callback bursts
- [`b8a2c9b161`](https://github.com/donwellsav/dwcue/commit/b8a2c9b16178c289daa6513de7d2619d550ac70a) — Anchor remote media source tabs at the bottom of the dock
- [`fafc2fc7cc`](https://github.com/donwellsav/dwcue/commit/fafc2fc7cc7b3245c514c31aa2c97157274b2ec3) — Add shared attenuation to group properties
- [`9b976139d3`](https://github.com/donwellsav/dwcue/commit/9b976139d3524a330299e6c19dcae47a48e34b29) — Let a playing QuickPlay continue into Up Next
- [`fd3644cbad`](https://github.com/donwellsav/dwcue/commit/fd3644cbada93c60b4e4fb1138743caa394553d5) — Dock QuickPlay controls in both workspace modes
- [`6648b2827a`](https://github.com/donwellsav/dwcue/commit/6648b2827aaecf2f6a53a5a94150b4a092090ab3) — Keep the audio queue limits covered by real-time checks
- [`930d69d1a7`](https://github.com/donwellsav/dwcue/commit/930d69d1a75b2b9bd5cf141e38bfb6ded4bbaa90) — Refresh the operator manual for dock and playback changes
- [`206d69b85c`](https://github.com/donwellsav/dwcue/commit/206d69b85c1761cdca91979f2539fe5842851b5b) — Make the current GO target easier to read
- [`ede83299da`](https://github.com/donwellsav/dwcue/commit/ede83299dab8c76885d30896cafc8fd341fc6aae) — Document the GO waiting and idle states
- [`6355da7d65`](https://github.com/donwellsav/dwcue/commit/6355da7d6597186f0f5f1c21a7a6463c90412581) — Keep cue names and warnings readable at small window sizes
- [`d6f47fd752`](https://github.com/donwellsav/dwcue/commit/d6f47fd7527ff1c3405a2544d3c77b1c6c5fdca4) — Keep the shortcut reference on one line
- [`062ff4993f`](https://github.com/donwellsav/dwcue/commit/062ff4993fa04eeded0ed169f16e0878a466b9ce) — Locate the queued cue in the playlist
- [`74811e4b0b`](https://github.com/donwellsav/dwcue/commit/74811e4b0b19c3fd2d4806cf4549a55735cb3928) — Keep playlist actions within reach on narrow panels
- [`bf2d2c8b52`](https://github.com/donwellsav/dwcue/commit/bf2d2c8b52a0b40ade67e69eeecb74bf52992e21) — Refresh the operator manual for the streamlined playlist
- [`9202b1b9df`](https://github.com/donwellsav/dwcue/commit/9202b1b9df058284ae353741570de7313a8c31c1) — Keep native activation on keyboard-focused buttons
- [`f7c6ff65fa`](https://github.com/donwellsav/dwcue/commit/f7c6ff65fa29af6bd7b5cddf2f47256c9ece8f57) — Give assigned show shortcuts priority after Tab
- [`c05d10ecab`](https://github.com/donwellsav/dwcue/commit/c05d10ecab8c5a137c70092a0b54dcfdce595c7e) — Keep failed project saves visible with Retry
- [`db12da552e`](https://github.com/donwellsav/dwcue/commit/db12da552ebb243e0a066b8be214d2e21adc16c0) — Make folder batches easy to select and import as groups
- [`f0d836f90d`](https://github.com/donwellsav/dwcue/commit/f0d836f90d4757805aac94a6a0441f9064ac0d6a) — Toggle playlist cue titles to media filenames
- [`a897176c0a`](https://github.com/donwellsav/dwcue/commit/a897176c0a61b2bd248654440cd1b38113c4c6ee) — Document folder imports and save recovery
- [`7229cc804d`](https://github.com/donwellsav/dwcue/commit/7229cc804d97ec92552ec973cabed3ba242721bd) — Keep Stop All available while editing
- [`a73de335a6`](https://github.com/donwellsav/dwcue/commit/a73de335a617274672ca5adf8c628d5aafb91635) — Keep playlist delete confirmations in the lower panel
- [`582a5ee3b9`](https://github.com/donwellsav/dwcue/commit/582a5ee3b99b614254e4f09af78d5a610454186f) — Import readable media when a subfolder cannot be scanned
- [`9c3d761794`](https://github.com/donwellsav/dwcue/commit/9c3d7617944b56947cad0fd78cc5534989c33531) — Read show files before acquiring show switch ownership
- [`c4ee00f016`](https://github.com/donwellsav/dwcue/commit/c4ee00f016eafebeb48046de261017464f503c2d) — Release show ownership while a save waits on storage
- [`7c233a943f`](https://github.com/donwellsav/dwcue/commit/7c233a943f4c9ec42b6008fb3ffea09729429b84) — Keep cue registration probes off the transport lock
- [`89d574e9dd`](https://github.com/donwellsav/dwcue/commit/89d574e9ddc709e54f286e134416b7b189528947) — Make docked imports easier to review and monitor
- [`45edd8c75a`](https://github.com/donwellsav/dwcue/commit/45edd8c75ab80660cf17ab54b6eec76d7779394d) — Document operator safety repairs and the import panels
- [`c43b68e9f9`](https://github.com/donwellsav/dwcue/commit/c43b68e9f9602c4ead869d9a1d5fa320f003ffa4) — Dock Quit decisions and reserve Escape for Stop All
- [`5ad46ba49e`](https://github.com/donwellsav/dwcue/commit/5ad46ba49eda29ea25203faf25cdef4067680935) — Dock unsaved changes before leaving a show
- [`bfcb75362b`](https://github.com/donwellsav/dwcue/commit/bfcb75362b2fd20adcaf390c333bca7c3863e418) — Document the docked Quit and save decisions
- [`7c0d18bb04`](https://github.com/donwellsav/dwcue/commit/7c0d18bb0424e88b69fbe2867951f212e0c5ec44) — Dock New Show and its destination picker
- [`534615e1ce`](https://github.com/donwellsav/dwcue/commit/534615e1ce656d849e886cacba121fbe3d986020) — Dock Open Project and guard GO during the switch
- [`78f9801a64`](https://github.com/donwellsav/dwcue/commit/78f9801a64b8da56f9a49653b521735db2b714a1) — Document the docked New Show and Open Project flows
- [`adc3bc81e0`](https://github.com/donwellsav/dwcue/commit/adc3bc81e06148b4e38b4b399a1216f0d147b355) — Dock progress for Open Recent and direct show opens
- [`2e3870df9c`](https://github.com/donwellsav/dwcue/commit/2e3870df9c2f356975b2a79f456a81dfb75083b6) — Document Open Recent and direct show progress
- [`7d68e57902`](https://github.com/donwellsav/dwcue/commit/7d68e57902645710ea4f8204e55e1a2aa4d788a6) — Dock show recovery and retain the verified playlist
- [`03e1847127`](https://github.com/donwellsav/dwcue/commit/03e1847127df92a0ac6b3b994bf2eacfcde50bc2) — Document the lower recovery panel
- [`e47b31a3c0`](https://github.com/donwellsav/dwcue/commit/e47b31a3c04ec3eddf6cffad763d267bab2fc4ec) — Dock cue and standby image selection
- [`ac515e22b8`](https://github.com/donwellsav/dwcue/commit/ac515e22b8a3523cf8ec992fa6bffc42bccadd89) — Keep typed picker paths while a folder loads
- [`6bb0bd8ad7`](https://github.com/donwellsav/dwcue/commit/6bb0bd8ad78222305b4cda9c54981b37fd461e78) — Document docked image selection
- [`7336b2977c`](https://github.com/donwellsav/dwcue/commit/7336b2977cb2161a957de3e9c9ad51dbb3a192d0) — Dock QuickPlay file selection
- [`773d2e4d17`](https://github.com/donwellsav/dwcue/commit/773d2e4d17f8e19f0b5c6949d48cb8f990571c07) — Document QuickPlay import in the lower panel
- [`07c7bacc91`](https://github.com/donwellsav/dwcue/commit/07c7bacc91dd85bc07c06d614f15ab6c3c1d4c05) — Dock cue media replacement in Properties
- [`450258ad58`](https://github.com/donwellsav/dwcue/commit/450258ad58b3df2ed5faedcef976c1db3702d7fa) — Document docked Replace Media and verification
- [`bed6272066`](https://github.com/donwellsav/dwcue/commit/bed6272066e6af1156510e8ac3a73536243daa5b) — Dock local media file and folder selection
- [`fc22561881`](https://github.com/donwellsav/dwcue/commit/fc22561881ea8fab762487061367a6cf0f50d8f7) — Dock the Spotify destination picker
- [`03ef672ee4`](https://github.com/donwellsav/dwcue/commit/03ef672ee4940bee44a6f8260825242fbc867fcd) — Move accent colors into User Interface settings
- [`cc3ed7acc1`](https://github.com/donwellsav/dwcue/commit/cc3ed7acc149ab981357d910ba58e7d0964ef880) — Document docked import and appearance controls
- [`7068755156`](https://github.com/donwellsav/dwcue/commit/7068755156563faba159096cea2203b779e5933d) — Dock remote media upload selection
- [`abe48d5b0d`](https://github.com/donwellsav/dwcue/commit/abe48d5b0dfcbd545f89e235d1bf50b393021c3a) — Document docked remote media uploads
- [`dea1973b29`](https://github.com/donwellsav/dwcue/commit/dea1973b2963d2c540f26e57df4f36300ae2c7ab) — Dock remote show archive import and download
- [`0af6b9d58d`](https://github.com/donwellsav/dwcue/commit/0af6b9d58d473db545edf2150cedd3760d7a6c4a) — Document docked remote show archives
- [`76b02e4281`](https://github.com/donwellsav/dwcue/commit/76b02e4281211066f5953b610dc9bba1c86ffec4) — Dock Test Card logo and mask image selection
- [`d2a8a29c60`](https://github.com/donwellsav/dwcue/commit/d2a8a29c60ea29643dfa08c77651a0ab8fa588c9) — Document docked Test Card image selection
- [`b2da1f8e97`](https://github.com/donwellsav/dwcue/commit/b2da1f8e971eefd6996da3428d7126b5fecb7859) — Dock Test Card and Time Left color pickers
- [`aab42e6211`](https://github.com/donwellsav/dwcue/commit/aab42e62111c69262e41b56bd9e2f40ee999c869) — Document docked color settings
- [`1ae8427d59`](https://github.com/donwellsav/dwcue/commit/1ae8427d593da3247b43aa4c4d4abfc620f63f93) — Dock Test Card and cue behavior choices
- [`680d9f4655`](https://github.com/donwellsav/dwcue/commit/680d9f4655a743ec8cc6792147cc183afaed450c) — Document docked Test Card and behavior choices
- [`b7288a5fc4`](https://github.com/donwellsav/dwcue/commit/b7288a5fc4e60f733e961e905fbe4dd5b2ebcc6e) — Dock backup music selectors
- [`d992d38b5d`](https://github.com/donwellsav/dwcue/commit/d992d38b5d35bb2f802285ede69c13e442360d8b) — Document docked backup music choices
- [`385d2d826d`](https://github.com/donwellsav/dwcue/commit/385d2d826d32cb260cda26a7feedf5ebe46313f7) — Dock Audio Routing choices
- [`a16dd464d5`](https://github.com/donwellsav/dwcue/commit/a16dd464d580249b0d6bbf212afd74c1de517d9d) — Refine the Group Level fader in Properties
- [`28fe722ade`](https://github.com/donwellsav/dwcue/commit/28fe722adeb5497cb654c775a96ef262b6de95f9) — Document docked audio routing and Group Level fader
- [`b059f39d91`](https://github.com/donwellsav/dwcue/commit/b059f39d91baef9356fd6948ff57effd4e68ca18) — Dock video display and framing choices
- [`fd00b1fbac`](https://github.com/donwellsav/dwcue/commit/fd00b1fbacf45f98d3c8230b2853a35009a77523) — Document docked video display and framing choices
- [`ecf7969f8e`](https://github.com/donwellsav/dwcue/commit/ecf7969f8eaf603d818192b777e34bfc6ff956c8) — Dock cue output device and ducking choices
- [`2faf67af01`](https://github.com/donwellsav/dwcue/commit/2faf67af01460944f27e68328a3263f694166e00) — Document docked cue output and ducking choices
- [`0aee819574`](https://github.com/donwellsav/dwcue/commit/0aee819574d42ae615dca6f5718afb41b3260fb9) — Dock audio loading status and repair review
- [`33b2087448`](https://github.com/donwellsav/dwcue/commit/33b208744826a7252d5aa3082b7ed105dc5a6535) — Document docked show status and repair review
- [`618e07dae6`](https://github.com/donwellsav/dwcue/commit/618e07dae60c32bdf267305738af1d92b740ca49) — Dock QuickPlay Settings choices
- [`04be9cd2dc`](https://github.com/donwellsav/dwcue/commit/04be9cd2dc1a391005799eac62393225f27e2ee3) — Document docked QuickPlay Settings choices
- [`5a3782750c`](https://github.com/donwellsav/dwcue/commit/5a3782750c398ba19f0ecd82d57190b1dc38ac71) — Dock remaining operator panel choices
- [`0861a3ab4f`](https://github.com/donwellsav/dwcue/commit/0861a3ab4ff2e87306d2c06d9855b67ff324ca57) — Document remaining docked operator controls
- [`25cd0b8896`](https://github.com/donwellsav/dwcue/commit/25cd0b88962853c44522a97ef5167452847b0b45) — Dock reconnect in detached QuickPlays
- [`fd7f974329`](https://github.com/donwellsav/dwcue/commit/fd7f97432900411e24eb2777812ce3c3ef5ce66e) — Document detached QuickPlays reconnect
- [`30dd3c4c82`](https://github.com/donwellsav/dwcue/commit/30dd3c4c82bb5e07bf74fd907f5e7557187e68b1) — Restore detached QuickPlays from a verified show
- [`7ebb4b71b7`](https://github.com/donwellsav/dwcue/commit/7ebb4b71b79ae41aa1be191d235a5af99ff595a4) — Document verified detached QuickPlays recovery
- [`5a869e6d3c`](https://github.com/donwellsav/dwcue/commit/5a869e6d3cdf37a9387fa30dfad3d10fc9b94675) — Retry missing metadata for an on-air video cue
- [`e57f506e64`](https://github.com/donwellsav/dwcue/commit/e57f506e6466a842f5164acd3fc79d1cea852d5f) — Recover audio promptly from clock stalls and seek timeouts
- [`1f978b7da4`](https://github.com/donwellsav/dwcue/commit/1f978b7da45a310969fedc4279c50e766f576ba1) — Recover picture while the current cue is on air
- [`5e259d0ba0`](https://github.com/donwellsav/dwcue/commit/5e259d0ba0f04c60e65fb7e44c1d17608ca0534f) — Shuffle upcoming playlist cues during live playback
- [`d1b9e39c1a`](https://github.com/donwellsav/dwcue/commit/d1b9e39c1ae7e75bbc360e2d006fadd57e0af558) — Check video frames across the authored cue range
- [`ed235cdd91`](https://github.com/donwellsav/dwcue/commit/ed235cdd91644146b46355653a848471abef6a71) — Restore macOS File menu and finish confirmed quit once
- [`655ec2a3c0`](https://github.com/donwellsav/dwcue/commit/655ec2a3c0b610b5edf2b1e67cd65cf0e3b67c16) — Reset video recovery when the engine show changes
- [`9767cfb210`](https://github.com/donwellsav/dwcue/commit/9767cfb2102a581d007b52e70f960c7719d10c4a) — Prepare 2.6.24 local Mac packages and operator manual \[skip ci\]
- [`73eb0dc822`](https://github.com/donwellsav/dwcue/commit/73eb0dc822ec6ef27d5ad897fdbfd90b7ae93014) — Record 2.6.24 release preparation and standard workflow
- [`3f8f42b247`](https://github.com/donwellsav/dwcue/commit/3f8f42b24784264130d3ee50298465fccfa0899f) — Update import safety checks for docked selectors
- [`cba6f2014c`](https://github.com/donwellsav/dwcue/commit/cba6f2014cb23e0cb9f407f4b8a3490c9e64c3e0) — Keep Test Card check compatible with release Node runtime
- [`9162819daa`](https://github.com/donwellsav/dwcue/commit/9162819daa8ef8a6ad2dba01f3eaca27db201dcb) — Include utility explicitly in audio output checks
- [`fe46d34afe`](https://github.com/donwellsav/dwcue/commit/fe46d34afe5d3b938d97b4add5d0aa654fb42ea5) — Release DonWells Cue 2.6.24 \[skip ci\]

## 2.6.23

Range: `v2.6.22..v2.6.23`. Tag commit: `9588e8a25cc871f8831c40eeb06a4c3bbcfe1ae7`.

25 commits (including merges). Net source comparison: `git diff v2.6.22 v2.6.23`.

- [`8af5a12f0b`](https://github.com/donwellsav/dwcue/commit/8af5a12f0b843ea20ea4e31fa2f819cbc965f231) — Add default shortcuts for Settings and cue Properties
- [`652c1d4828`](https://github.com/donwellsav/dwcue/commit/652c1d48280612d3c4faf0291526b0641817644d) — Document Settings and Properties keyboard defaults
- [`79ed56ede6`](https://github.com/donwellsav/dwcue/commit/79ed56ede6a5362885750367f02ff35ce443be0f) — Add playlist shuffle and opt-in backup music
- [`bf7a65c4f2`](https://github.com/donwellsav/dwcue/commit/bf7a65c4f20aa2293c1c0a5c2cc444c50eb1e301) — Document shuffle and backup music workflow
- [`355b93aeca`](https://github.com/donwellsav/dwcue/commit/355b93aecaee0320bfb960fd8342fdc01417fc52) — Prepare backup music again after playback stops
- [`05212a0694`](https://github.com/donwellsav/dwcue/commit/05212a06945c762c3453fece34edb9c14301f323) — Record repeated backup handoff regression
- [`7a67dacf3d`](https://github.com/donwellsav/dwcue/commit/7a67dacf3d873dd1d65efccc985d5161bc85cd8e) — Align playlist folder identity on one row
- [`df1cb4837b`](https://github.com/donwellsav/dwcue/commit/df1cb4837bc05f101ce83abb256a43857e8c55bb) — Add QuickPlays panel and detach shortcuts
- [`bc3fee61f3`](https://github.com/donwellsav/dwcue/commit/bc3fee61f364ccb81d4e81b2c1bf2c0b2a6cb6d3) — Expose group shuffle and consolidate group cueing properties
- [`0f7dac1d8c`](https://github.com/donwellsav/dwcue/commit/0f7dac1d8c814ad9348005effe73363e502e4ec6) — Update the operator manual for group cueing and QuickPlays controls
- [`71a9e1046d`](https://github.com/donwellsav/dwcue/commit/71a9e1046de0bf3511f30a0bebdd94716c091e2d) — Publish late trigger order for automatic cue handoffs
- [`1b431e0995`](https://github.com/donwellsav/dwcue/commit/1b431e0995872b86765650a5b69f72e8b68026f0) — Document automatic video handoffs and black-output recovery
- [`dc8db4f4c7`](https://github.com/donwellsav/dwcue/commit/dc8db4f4c73ba0173fc5f688a5d53e09168639fa) — Hold the last video frame through cue handoffs
- [`1092d12f73`](https://github.com/donwellsav/dwcue/commit/1092d12f73b11955cd7a36e4c42eefed225f499e) — Document video handoff playback and repeat measurements
- [`2be8076421`](https://github.com/donwellsav/dwcue/commit/2be80764215396124fa5f1da37eba09ab70aef2a) — Keep Program video visible while auditioning the same item
- [`1ff7f8a4f6`](https://github.com/donwellsav/dwcue/commit/1ff7f8a4f697b840136e4c852073bc62773c0878) — Add a device setting for operator tooltips
- [`3a5dd01716`](https://github.com/donwellsav/dwcue/commit/3a5dd01716b746adcdb20245f9bac7393445b7c8) — Document the tooltip preference and Program picture during Preview
- [`f732f4f984`](https://github.com/donwellsav/dwcue/commit/f732f4f9847c48ced8ce6019ecd9a64e3021af9a) — Set DonWells Cue version to 2.6.23
- [`2f2a4b13cf`](https://github.com/donwellsav/dwcue/commit/2f2a4b13cfc790030164881ee2b70d9ecfe6b6b1) — Refresh the operator manual for 2.6.23
- [`3463c66ede`](https://github.com/donwellsav/dwcue/commit/3463c66ede4f8e4f66f6dc6966bf432fd985eb0c) — Wait for the automatic music handoff in the runtime test
- [`372102e016`](https://github.com/donwellsav/dwcue/commit/372102e016777fbfa1fd35df97c8b0ca93fd7238) — Wait for the resumed cue in the sequencer test
- [`f4697481a6`](https://github.com/donwellsav/dwcue/commit/f4697481a6899ed97b1450a7b963c844946fe4fb) — Wait for the software output catalog before testing a driver stall
- [`1e055b6996`](https://github.com/donwellsav/dwcue/commit/1e055b6996e17d21e3a2f0c6ac3a45dfae64bc83) — Assert the backup notice after the sequencer delivers it
- [`a0e484832b`](https://github.com/donwellsav/dwcue/commit/a0e484832b743c5fe63026747b7373ff5c6d7246) — Document the Linux runtime requirement
- [`9588e8a25c`](https://github.com/donwellsav/dwcue/commit/9588e8a25cc871f8831c40eeb06a4c3bbcfe1ae7) — Merge pull request #29 from donwellsav/release/2.6.23

## 2.6.22

Range: `v2.6.21..v2.6.22`. Tag commit: `85ce0ae591b46a1eeb3ff7916e6a5e3b860920a4`.

54 commits (including merges). Net source comparison: `git diff v2.6.21 v2.6.22`.

- [`37fca7adda`](https://github.com/donwellsav/dwcue/commit/37fca7addac6947c0a2883ddf48e3fd3a812c1eb) — Place show warnings beside the session name
- [`34b24a20af`](https://github.com/donwellsav/dwcue/commit/34b24a20af1ce97910e94c81c99413e499844337) — Preserve native copy for selected text
- [`af85c8e08f`](https://github.com/donwellsav/dwcue/commit/af85c8e08f339e2a5b89a30462f463833ed3a97c) — Default Play Selected and Toggle Loop shortcuts
- [`f111804578`](https://github.com/donwellsav/dwcue/commit/f1118045780d9a55e6ef13c90e0ccd0eb5fc1a32) — Start playlist cue numbering at one
- [`65ff706bf5`](https://github.com/donwellsav/dwcue/commit/65ff706bf52e5bc6c0b7fd8718e887d1c6eeed51) — Document playlist and live control follow-ups
- [`0625d9b2c1`](https://github.com/donwellsav/dwcue/commit/0625d9b2c10d1b6be2dea91d725a4f1e507f43bf) — Keep About attribution concise
- [`1c63869164`](https://github.com/donwellsav/dwcue/commit/1c63869164f807a213dbb0f12ea28b29643f3b72) — Keep cold project Open in control of the loading overlay
- [`1775d167e7`](https://github.com/donwellsav/dwcue/commit/1775d167e73bd91b22298957c84f8657392815e2) — Keep Settings tabs on one row and simplify About credit
- [`3cfb847694`](https://github.com/donwellsav/dwcue/commit/3cfb847694b6f2e2a2eabe34c2557d537322881d) — Preserve fine detail in standby still captures
- [`6c41dc7a5b`](https://github.com/donwellsav/dwcue/commit/6c41dc7a5b0eb40741f0d82d99f8dade428bdd0a) — Simplify the show header and restore countdown size
- [`e51dd3d9a3`](https://github.com/donwellsav/dwcue/commit/e51dd3d9a36916da3a4f59ddc362181888c2fd2d) — Dock show settings and surface updates in the header
- [`0bc07296b5`](https://github.com/donwellsav/dwcue/commit/0bc07296b5b0124e9e0ac2ca10f961dbdbbf8c50) — Document docked settings and update controls
- [`85b2573d1a`](https://github.com/donwellsav/dwcue/commit/85b2573d1a6645ad0f220e8fe385089b5aa16ee7) — Align the settings dock with the cue workspace
- [`4f86882e6d`](https://github.com/donwellsav/dwcue/commit/4f86882e6d9c0ed0ddf9cd1d2dd70fa05c7fde09) — Refresh Settings screenshots in the operator manual
- [`044e0cb3c5`](https://github.com/donwellsav/dwcue/commit/044e0cb3c5f9a791897221e4e25b3737d5ce50bf) — Give the cue list priority when resizing lower panels
- [`448c9e9132`](https://github.com/donwellsav/dwcue/commit/448c9e91320272196b99f45d02a976c93176385e) — Document the shared lower panel resize grip
- [`458177f68c`](https://github.com/donwellsav/dwcue/commit/458177f68c6f1766a2d080b323eade41f5ff7639) — Fit Settings controls to the live cue workspace
- [`216538dd79`](https://github.com/donwellsav/dwcue/commit/216538dd7913fbcfd4695f3326341d5c1430c52b) — Refresh the operator manual for compact Settings
- [`a3256ade34`](https://github.com/donwellsav/dwcue/commit/a3256ade342f732fda0142010f68a6c6e779c1d5) — Flatten Settings into aligned operator panels
- [`4bb37a75ac`](https://github.com/donwellsav/dwcue/commit/4bb37a75ac56d3933d5cfa9222ed669de503d6ed) — Refresh manual for single-level Settings
- [`f98184f1f5`](https://github.com/donwellsav/dwcue/commit/f98184f1f57126e526393b89a178e64a0f98e8c9) — Fit interface and video settings to the dock
- [`b03fe0ecb1`](https://github.com/donwellsav/dwcue/commit/b03fe0ecb1ac43b60339e71fa4103cd9cb1c265f) — Refresh manual for compact Settings panels
- [`f73d19ecfd`](https://github.com/donwellsav/dwcue/commit/f73d19ecfdf5e4c8b090dcce9e2f3f502d11960d) — Align every tab in the Settings dock
- [`58d7d9f86c`](https://github.com/donwellsav/dwcue/commit/58d7d9f86c3867d63da591e3638e88e340d5ac86) — Refresh operator manual for the aligned Settings dock
- [`65f9e9b298`](https://github.com/donwellsav/dwcue/commit/65f9e9b2987804f82c465c43b11ab824c92df9ce) — Dock playlist imports and align cue properties
- [`0b1b7bad54`](https://github.com/donwellsav/dwcue/commit/0b1b7bad54a980c830ba23d2a5ab50af82dfeb36) — Keep cue controls available when behavior fields are omitted
- [`8beb03eb8b`](https://github.com/donwellsav/dwcue/commit/8beb03eb8b82abb4daa2272cef0469842b4d912a) — Refresh manual for docked imports and cue properties
- [`c8c198b81e`](https://github.com/donwellsav/dwcue/commit/c8c198b81e3f41705fac2216ded625e8713b1c2f) — Dock show archive import and export
- [`17f4f400ac`](https://github.com/donwellsav/dwcue/commit/17f4f400ac8eecc86e932f259e9cdb7e715eac46) — Read Spotify review metadata separately from downloader logs
- [`41d1305675`](https://github.com/donwellsav/dwcue/commit/41d1305675e541921d8f75ec315bfb3fd1af15f3) — Keep import progress and results visible in the dock
- [`cc375f941f`](https://github.com/donwellsav/dwcue/commit/cc375f941f528623d17e7e3eca875b9cd7269775) — Document docked archives and active import controls
- [`fd0178def8`](https://github.com/donwellsav/dwcue/commit/fd0178def826a684fd5dd134b5d2f7573f58c6ad) — Keep Stop All and GO available during LTC edits
- [`94d028bce2`](https://github.com/donwellsav/dwcue/commit/94d028bce22886c4a539376f864b2d711418bced) — Document LTC edit recovery and verification
- [`4b4f180fd7`](https://github.com/donwellsav/dwcue/commit/4b4f180fd75e922582386d04b77a8e6861048f29) — Keep control startup independent of the default audio driver
- [`e2ddeb9bee`](https://github.com/donwellsav/dwcue/commit/e2ddeb9bee233ad631273bd5647fa4a9fdb90410) — Bound engine process shutdown when the audio driver hangs
- [`fd1cba19e0`](https://github.com/donwellsav/dwcue/commit/fd1cba19e0ffda85f8166fe2b3a436ea7a665606) — Document engine startup and shutdown recovery
- [`b96070379c`](https://github.com/donwellsav/dwcue/commit/b96070379c7305bbb3af6e95d2d869aa9f9fe13b) — Keep cold audio starts independent across outputs
- [`22e72d24b4`](https://github.com/donwellsav/dwcue/commit/22e72d24b4f87e5ab98ab7ace4b4b92f1091fada) — Rename One Shots to QuickPlays in the app
- [`bf196c635b`](https://github.com/donwellsav/dwcue/commit/bf196c635b80e816996d7d89383f411d5c74a1aa) — Give QuickPlays 11 through 20 shifted number shortcuts
- [`bbe27c48f0`](https://github.com/donwellsav/dwcue/commit/bbe27c48f05e0a3de3b0a0b339c9ef9d76bac900) — Polish the live workspace with docked Reka tabs
- [`e740b2dd3e`](https://github.com/donwellsav/dwcue/commit/e740b2dd3e1b98c4c2d7743e27dc4939f9c42bc3) — Update the workplan and manual for cold outputs and QuickPlays
- [`33baacfaa2`](https://github.com/donwellsav/dwcue/commit/33baacfaa26096de295860e1028586ec736ddd73) — Keep the audience picture in a 16:9 frame
- [`94c6dad2a5`](https://github.com/donwellsav/dwcue/commit/94c6dad2a5e6c7cf7f73493b82590b2d48767743) — Document 16:9 video output and capture
- [`3b69f60eab`](https://github.com/donwellsav/dwcue/commit/3b69f60eab3ef8d16be081f722d08dd3a578bcd2) — Add proportional video framing presets and custom canvas sizes
- [`fe50b8c00a`](https://github.com/donwellsav/dwcue/commit/fe50b8c00a67d98f55112866d0f84038a846be07) — Refresh the operator manual for QuickPlays and video framing
- [`8832230d83`](https://github.com/donwellsav/dwcue/commit/8832230d835e6c6e7b63a43649790a44d97c8151) — Flag video decode failures before show playback
- [`d44662c3e3`](https://github.com/donwellsav/dwcue/commit/d44662c3e374b8266550e034df189c83dd17cf72) — Document the pre-show video check
- [`6333f515c7`](https://github.com/donwellsav/dwcue/commit/6333f515c7b4cb3f07bf46dbb461fe2ce4ccd102) — Set DonWells Cue version to 2.6.22
- [`c04c117930`](https://github.com/donwellsav/dwcue/commit/c04c1179307e74d638bf1cf5e83172bb7b13a626) — Build the 2.6.22 operator manual
- [`4e1c450987`](https://github.com/donwellsav/dwcue/commit/4e1c450987b5a8e67e7a59efdd2977c7464cf351) — Keep the audio test context alive through device retirement
- [`f6306b64d2`](https://github.com/donwellsav/dwcue/commit/f6306b64d2d6908b92e6b6a40f3ad4c08da43e55) — Record the audio fixture verification for 2.6.22
- [`a00bddd347`](https://github.com/donwellsav/dwcue/commit/a00bddd3478ba8a9f3f63cdaf1d9b4fdd425b022) — Wait for the software device catalog in the cold output test
- [`f9a5839548`](https://github.com/donwellsav/dwcue/commit/f9a58395489a9b926cc5066b3f3feb3e67a1cc91) — Wait for terminal cue actions in the runtime fixture
- [`85ce0ae591`](https://github.com/donwellsav/dwcue/commit/85ce0ae591b46a1eeb3ff7916e6a5e3b860920a4) — Merge pull request #28 from donwellsav/release/2.6.22

## 2.6.21

Range: `v2.6.20..v2.6.21`. Tag commit: `079a7e6afa7eabb8be770f089a59c4c6fef91533`.

13 commits (including merges). Net source comparison: `git diff v2.6.20 v2.6.21`.

- [`b2c9391669`](https://github.com/donwellsav/dwcue/commit/b2c9391669971159deca64eb8a964a0948d8b2f6) — Correct DonWells Cue About attribution
- [`c14cf721ae`](https://github.com/donwellsav/dwcue/commit/c14cf721ae1ddb27f5b3d8ac2a6fd1baf5222733) — Keep the silence countdown steady in the header
- [`7305c9bdab`](https://github.com/donwellsav/dwcue/commit/7305c9bdabc5f9c508ea616afeb35012f033b3cf) — Set quick One Shot and Up Next keyboard defaults
- [`f86c0edbe5`](https://github.com/donwellsav/dwcue/commit/f86c0edbe55dad6da6a345af637fa3b45e14c35d) — Document quick cueing defaults and queue header warnings
- [`f0b9781e34`](https://github.com/donwellsav/dwcue/commit/f0b9781e34966fdb479066731e9c93729fdb5eb7) — Unify header warnings and add Video Output shortcut
- [`7cdc95af2f`](https://github.com/donwellsav/dwcue/commit/7cdc95af2fa01e05ee8613a71b8c64bb0e74578d) — Document header warnings and Video Output shortcut
- [`164c7c8c5a`](https://github.com/donwellsav/dwcue/commit/164c7c8c5a96a0d4cbca865cf42a7f7f3be33ccd) — Add standby still capture and a dedicated Shortcuts tab
- [`bdcc79a2b2`](https://github.com/donwellsav/dwcue/commit/bdcc79a2b2df5c90e9eab39759327957a547835d) — Use direct One Shot playback in Edit and Show Mode
- [`100247ab6b`](https://github.com/donwellsav/dwcue/commit/100247ab6b139d0d1810e8c61d46d960cd74a6f2) — Keep Shortcuts controls and Settings tabs visible
- [`7e3019a98b`](https://github.com/donwellsav/dwcue/commit/7e3019a98b77d9febd88cac61d56ebdd9b354cdf) — Update operator manual for standby stills and direct One Shots
- [`889abd569d`](https://github.com/donwellsav/dwcue/commit/889abd569da10a32d6cd0edb75b029b436e5cf42) — Bump DonWells Cue to 2.6.21
- [`43682884a3`](https://github.com/donwellsav/dwcue/commit/43682884a3a59b719193dc32ba460e52d1026c91) — Prepare the 2.6.21 operator manual and release notes
- [`079a7e6afa`](https://github.com/donwellsav/dwcue/commit/079a7e6afa7eabb8be770f089a59c4c6fef91533) — Merge pull request #27 from donwellsav/release/2.6.21

## 2.6.20

Range: `v2.6.19..v2.6.20`. Tag commit: `515ebd28f03dc6d3468cbc1dac30ab85b0208aec`.

50 commits (including merges). Net source comparison: `git diff v2.6.19 v2.6.20`.

- [`fe8e396d15`](https://github.com/donwellsav/dwcue/commit/fe8e396d150782dcd4405ae4228f9d744fb0fbc0) — Import repeated Spotify playlist entries as separate cues
- [`4475f0aab5`](https://github.com/donwellsav/dwcue/commit/4475f0aab5788ef0ee8eeaad9803b964212e1ee0) — Skip repeated Spotify tracks during import
- [`9a919ea80e`](https://github.com/donwellsav/dwcue/commit/9a919ea80e7efe9d57396a92808c80e9bcbf4b73) — Keep Stop All available during media and archive transfers
- [`c081e81b7d`](https://github.com/donwellsav/dwcue/commit/c081e81b7d280a3b6bc4475dc1b629d0778cb20e) — Keep native picker selections when folder history fails
- [`ef43b94359`](https://github.com/donwellsav/dwcue/commit/ef43b94359e52bb91e1871b706f4fcd3bef85709) — Preserve the running show until New or Open succeeds
- [`e97ffdc945`](https://github.com/donwellsav/dwcue/commit/e97ffdc945f69fb73ab2c965552f66c289f4dcf4) — Keep Stop All available during session recovery
- [`3acda847df`](https://github.com/donwellsav/dwcue/commit/3acda847df4db94ae7c51c4da47e446854f6a1f5) — Keep Stop All available during file selection
- [`d5aa6c6783`](https://github.com/donwellsav/dwcue/commit/d5aa6c67834454e38d5795da9cd8b81331bc36ec) — Keep overlapping actions from replacing save prompts
- [`4ab488ddf5`](https://github.com/donwellsav/dwcue/commit/4ab488ddf545e10a4ec78dd3c3895735bd7e661e) — Allow choosing another show after cue-list loading fails
- [`8effcf36e6`](https://github.com/donwellsav/dwcue/commit/8effcf36e66af602ceac82714a8a19345e64847e) — Keep Spotify imports usable when preferences cannot save
- [`fdbf1237da`](https://github.com/donwellsav/dwcue/commit/fdbf1237dab5f6bd4ced5b8ae4cef2f18ea21612) — Keep Spotify short links recoverable through import
- [`261aa8ae45`](https://github.com/donwellsav/dwcue/commit/261aa8ae4591d3fbd8684389f9b2f901df299146) — Skip unusable Spotify rows during review
- [`8ed9ac7883`](https://github.com/donwellsav/dwcue/commit/8ed9ac7883ac6883e58e855646e3d509358e34e0) — Deliver Stop All independently of the control socket
- [`36e948a698`](https://github.com/donwellsav/dwcue/commit/36e948a698a97046b601325a5959a7327ab7b7bd) — Keep cue starts locked until the reconnected show is verified
- [`a63de49434`](https://github.com/donwellsav/dwcue/commit/a63de49434d7cbc588c68ee10ce112515741dba9) — Reject cue starts queued before Stop All
- [`540c11433e`](https://github.com/donwellsav/dwcue/commit/540c11433ea9d3f6ce1f22bf80174d58d2384b72) — Refuse Open requests that expire before switching shows
- [`4a932e4a82`](https://github.com/donwellsav/dwcue/commit/4a932e4a8291b28f783df758ad1a0252d140c713) — Keep Stop All available while Open waits
- [`755d72aee6`](https://github.com/donwellsav/dwcue/commit/755d72aee603dbd54702d06edd78c872761f1333) — Keep the Stop All shortcut active with One Shots hidden
- [`01fcc39c8d`](https://github.com/donwellsav/dwcue/commit/01fcc39c8d5b7924db409a29b26834bee52034f6) — Update the operator manual and workplan for Stop All
- [`7c3a2cf473`](https://github.com/donwellsav/dwcue/commit/7c3a2cf473f143ec23eb435159a0dcd9ca86bafe) — Remove upstream LivePlay project and archive imports
- [`f481a91f18`](https://github.com/donwellsav/dwcue/commit/f481a91f1849c23714958e6133fe833853345442) — Document native show formats and remaining import blockers
- [`f33409e864`](https://github.com/donwellsav/dwcue/commit/f33409e86441b8c8172939297f9f9325086d7bc2) — Keep transport accessible during archive transfers
- [`cc4338251c`](https://github.com/donwellsav/dwcue/commit/cc4338251c948b06da1b5f8ddad2d8950014f750) — Hydrate repaired shows before offering to save
- [`ba945ffdf7`](https://github.com/donwellsav/dwcue/commit/ba945ffdf7da63fcefd96b96c34bcbdb42892b3a) — Keep successful media imports and surface per-file warnings
- [`87532e78bf`](https://github.com/donwellsav/dwcue/commit/87532e78bf5c66c1b1bd9123dba5c62d1e88d5a5) — Document archive and media import recovery
- [`aa280710eb`](https://github.com/donwellsav/dwcue/commit/aa280710ebe146b17fd29a94b8497df60f955339) — Prevent expired New Show from switching projects
- [`96f805cfcb`](https://github.com/donwellsav/dwcue/commit/96f805cfcb236c0b5aae2594433c425e0b34c449) — Document New Show timeout recovery
- [`dba52ff8d6`](https://github.com/donwellsav/dwcue/commit/dba52ff8d6eafe29aa649d272e6fcff937199267) — Keep Program transport responsive during named output open
- [`a04de3292e`](https://github.com/donwellsav/dwcue/commit/a04de3292efd96abb72dd349274ebdf0a99e9d26) — Recover controller transport after a canceled cue start
- [`db4515cf79`](https://github.com/donwellsav/dwcue/commit/db4515cf79a02bfd004669e148616624d947969b) — Document recovery from a stalled Program output
- [`b2fb8c7666`](https://github.com/donwellsav/dwcue/commit/b2fb8c76660b163f75c84fa8f6b4b51597feda39) — Keep transport available while System Default opens
- [`33baaa2c29`](https://github.com/donwellsav/dwcue/commit/33baaa2c29f8173f426ef302bdf9ad37efcb6b29) — Isolate Program LTC output opening from other cues
- [`9031ba33fe`](https://github.com/donwellsav/dwcue/commit/9031ba33fea9f0806575d3a44be235f71f6b29d7) — Keep Program controls available during AV Sync setup
- [`9cd23cb28e`](https://github.com/donwellsav/dwcue/commit/9cd23cb28ec28bf54738c3f49268c63dbb18bb03) — Document System Default, LTC and diagnostic recovery
- [`fba85bbee7`](https://github.com/donwellsav/dwcue/commit/fba85bbee79fad273def740827a551a670c53f95) — Keep transport available while project output settings open
- [`1aac23a7b9`](https://github.com/donwellsav/dwcue/commit/1aac23a7b92e96df1d81f53060df2d8d6671dea5) — Keep transport available while a cue output selection opens
- [`48105b30d8`](https://github.com/donwellsav/dwcue/commit/48105b30d80b60f92d835e069aa59c34f458d309) — Save output choices only after engine acceptance
- [`44525ac2e9`](https://github.com/donwellsav/dwcue/commit/44525ac2e9ed8cc1e61894e47c2778a053072705) — Document output selection cancellation and recovery
- [`8052ab021c`](https://github.com/donwellsav/dwcue/commit/8052ab021c26ebea53f80f2b3043ed299789acb3) — Keep show loaders independent of audio device startup
- [`2787b198a2`](https://github.com/donwellsav/dwcue/commit/2787b198a25e2da4e63d8fb505abe83857c55a89) — Document background audio output preparation
- [`1c4eedac11`](https://github.com/donwellsav/dwcue/commit/1c4eedac11db3aef89131bbbb970ad0f3d3470b2) — Keep media revision probes off the queued loader
- [`f6c425694d`](https://github.com/donwellsav/dwcue/commit/f6c425694d159ccc0b34e7ab3cfcad9122ddf5e8) — Resolve playlist media paths outside show locks
- [`51442d6746`](https://github.com/donwellsav/dwcue/commit/51442d6746dca6179f24a942ea86995f0fe191d0) — Document media lookup and revision isolation
- [`8a0660dc05`](https://github.com/donwellsav/dwcue/commit/8a0660dc05fc8d51bf77c6184352f8a0c3513909) — Publish healthy cues while sibling media is stalled
- [`293f46586d`](https://github.com/donwellsav/dwcue/commit/293f46586da832b5f5c5a47a50352713f8674c8c) — Document independent cue loading
- [`ba43d55b7f`](https://github.com/donwellsav/dwcue/commit/ba43d55b7fcae9e05ac5e015c9d34faf3dcab9a9) — Keep backup GO independent of stalled Program preparation
- [`f028467864`](https://github.com/donwellsav/dwcue/commit/f028467864d01df0b10cfb7da224cf2251c9cfbe) — Document backup GO during Program preparation stalls
- [`f14629d954`](https://github.com/donwellsav/dwcue/commit/f14629d954a0ab6c312f4f37e4eec9b101cf84ea) — Bump DonWells Cue to 2.6.20
- [`cf2860c899`](https://github.com/donwellsav/dwcue/commit/cf2860c899d743837abea3ca7fb5a50f947b5068) — Update 2.6.20 operator manual and release docs
- [`515ebd28f0`](https://github.com/donwellsav/dwcue/commit/515ebd28f03dc6d3468cbc1dac30ab85b0208aec) — Merge pull request #26 from donwellsav/release/2.6.20

## 2.6.19

Range: `v2.6.18..v2.6.19`. Tag commit: `42a58c4f70fe1fba091818638cfb132331c77f31`.

4 commits (including merges). Net source comparison: `git diff v2.6.18 v2.6.19`.

- [`60086ef3d2`](https://github.com/donwellsav/dwcue/commit/60086ef3d2306c935691a39f7d73b788855c27d2) — Use bundled FFmpeg for Spotify playlist review
- [`530661dcc2`](https://github.com/donwellsav/dwcue/commit/530661dcc2b9adca1166dfddb1a0e55a9abe938e) — Finish large Spotify reviews in playlist order
- [`48ebe0b17b`](https://github.com/donwellsav/dwcue/commit/48ebe0b17b469c1b966b64c2f9a9a9f44afb7d75) — Keep operator app visible during display identification
- [`42a58c4f70`](https://github.com/donwellsav/dwcue/commit/42a58c4f70fe1fba091818638cfb132331c77f31) — Prepare DonWells Cue 2.6.19 and operator manual

## 2.6.18

Range: `v2.6.17..v2.6.18`. Tag commit: `5e7eca6206ba290dea812bb4a053624371cfa91c`.

75 commits (including merges). Net source comparison: `git diff v2.6.17 v2.6.18`.

- [`2ea5984d45`](https://github.com/donwellsav/dwcue/commit/2ea5984d458b0de5240017fe225b242e80c18610) — Fix live-show import and playback reliability
- [`a9a86a39b0`](https://github.com/donwellsav/dwcue/commit/a9a86a39b0f8b75cea7a022548ab2b6a76c17256) — Fix secondary audio clock resync and sample continuity
- [`23014289f3`](https://github.com/donwellsav/dwcue/commit/23014289f38e0d7547b4e837bd3e726f46c6d504) — Update reliability documents to the committed show checkpoint
- [`4105c02dee`](https://github.com/donwellsav/dwcue/commit/4105c02dee64e7abe466fff4a0046a9c34cbf774) — Make historical audit source links portable
- [`6d99a4626a`](https://github.com/donwellsav/dwcue/commit/6d99a4626a9c9a2041b1d76046ef5f9cc03391d2) — Refresh operator manual for the current show-reliability source
- [`47faa78575`](https://github.com/donwellsav/dwcue/commit/47faa78575a45e508844a8c221d4dd7f6fea6971) — Record prioritized deep bug hunt and software proof plan
- [`dc6465ae25`](https://github.com/donwellsav/dwcue/commit/dc6465ae253f105b74dad65939fd32e3d5e06249) — Reject invalid project metadata before changing the current show
- [`deca69adb1`](https://github.com/donwellsav/dwcue/commit/deca69adb13f46e2e97043a4a07a03ec7ccf83a5) — Hold enclosing groups when an automatic follow fails
- [`83bf969d64`](https://github.com/donwellsav/dwcue/commit/83bf969d64b1a22c11d133cf9d973614597a0bcb) — Clear stale arming and selection when loading another show
- [`f08a20ba6b`](https://github.com/donwellsav/dwcue/commit/f08a20ba6b40e5eb7abf6c50bcb7a6a4c6bdc0da) — Bind Spotify setting saves and rollback to the requesting show
- [`1ecb9db745`](https://github.com/donwellsav/dwcue/commit/1ecb9db74529fb116c2596f5a8e9ce5fc7cdadc1) — Settle YouTube download failures and honor cancellation during setup
- [`0eeccfb3a0`](https://github.com/donwellsav/dwcue/commit/0eeccfb3a072011711b9ed207a27fe8bf99c30ef) — Reject unsafe time edits before disturbing queued audio
- [`2adf45210c`](https://github.com/donwellsav/dwcue/commit/2adf45210cc45254fbc21e6afb7a6d81b5a3db27) — Parse server project metadata before tearing down the current show
- [`8e96e39439`](https://github.com/donwellsav/dwcue/commit/8e96e394397826ed893ff63e64babc729fb3d1a5) — Update audit records and operator manual for the deep bug hunt
- [`d6753da5aa`](https://github.com/donwellsav/dwcue/commit/d6753da5aa36d71b8ec6bca061a79986e0de1e72) — Plan ordered playback repairs starting with storage stalls
- [`b9ce3336b6`](https://github.com/donwellsav/dwcue/commit/b9ce3336b64fe819508a8c61c96f64244d2840f7) — Keep immediate stop independent of decoder storage waits
- [`6531adf80d`](https://github.com/donwellsav/dwcue/commit/6531adf80df2c1a6df06b9788ac8bf6226d06e3c) — Keep Stop All responsive during cold cue preparation
- [`5383be57ac`](https://github.com/donwellsav/dwcue/commit/5383be57acf4e6cf712a088bed309cf648897a3c) — Retry valid prepared follows after transient render contention
- [`1345293b0f`](https://github.com/donwellsav/dwcue/commit/1345293b0f6345911d88b95910d95d3c11527a91) — Exercise continuous decoded PCM throughout clock endurance tests
- [`4192deb358`](https://github.com/donwellsav/dwcue/commit/4192deb3585a91392ef957d7745959c6ac48ec77) — Refuse malformed nested project data before changing the show
- [`d2df5d5b45`](https://github.com/donwellsav/dwcue/commit/d2df5d5b455bb8879ed4b03fa0a9abc85e30f00e) — Prevent overflow in long-position LTC timing
- [`0f154eac1b`](https://github.com/donwellsav/dwcue/commit/0f154eac1b661eb82bb8a4b2b9041dcb32e54c11) — Exercise sustained mixed video presentation in the isolated fixture
- [`153a1a73ec`](https://github.com/donwellsav/dwcue/commit/153a1a73ec189d96af3e78d7add5b67d87ea92ba) — Invalidate interrupted preparation and defer stopped boundary seeks
- [`b70c22604f`](https://github.com/donwellsav/dwcue/commit/b70c22604f95dd99ce51826d7f61e8bb516d5b84) — Update workplan and operator manual for ordered playback repairs
- [`492aca0d4d`](https://github.com/donwellsav/dwcue/commit/492aca0d4dfac4d86cc86ccfd02c782c05354fc7) — Complete visibility comparison and close software workplan
- [`95a94e7c2f`](https://github.com/donwellsav/dwcue/commit/95a94e7c2f9acde5b0c74abafe80e90d31639608) — Release engine ownership before decoder teardown waits
- [`cdaffded11`](https://github.com/donwellsav/dwcue/commit/cdaffded11b94eab2fe40e20a7dc403e100fd468) — Keep Preview storage preparation independent of Program transport
- [`baa5766d0e`](https://github.com/donwellsav/dwcue/commit/baa5766d0e719efd73be4f6d75b8eddae76058a6) — Keep active audio edits out of transport render gates
- [`384b48f7a5`](https://github.com/donwellsav/dwcue/commit/384b48f7a560088d27ab9244646b078fd1fe9fff) — Release project transport ownership during live decoder edits
- [`ade111cea8`](https://github.com/donwellsav/dwcue/commit/ade111cea816a9178b9e8f518c81a687e7807848) — Keep Stop responsive during direct cue replay I/O
- [`80e48c3d25`](https://github.com/donwellsav/dwcue/commit/80e48c3d2567e57f3ac9183a4f60df7856888f89) — Retire removed cue decoders outside project transport ownership
- [`c2673f9151`](https://github.com/donwellsav/dwcue/commit/c2673f91511fbded7323c4ada54c80178e64a709) — Keep RT safety guard aligned with nonblocking decoder service
- [`44340064c3`](https://github.com/donwellsav/dwcue/commit/44340064c302026d96b3c0f155c80e7a56c22333) — Preserve the latest seek intent during decoder contention
- [`e1d5031513`](https://github.com/donwellsav/dwcue/commit/e1d50315135ba271406e94e8bd827d198b888aec) — Fence Preview completions with their published state identity
- [`1d5a3c5957`](https://github.com/donwellsav/dwcue/commit/1d5a3c5957127a4e14a8e2e1b33c6d9082b4fb1a) — Update playback workplan and operator manual for Preview storage repairs
- [`d13c94ada5`](https://github.com/donwellsav/dwcue/commit/d13c94ada57655c1de521ef4bdedf0b3019defcd) — Isolate blocked decoder reads with fixed shared workers
- [`6d570e14b4`](https://github.com/donwellsav/dwcue/commit/6d570e14b4c27c5bfa431406b8b0c40e8a1e41a8) — Decouple blocked decoder lifetime from engine stop and restart
- [`42ab5af524`](https://github.com/donwellsav/dwcue/commit/42ab5af5242632c766664e03422422243532ed27) — Cache routing gains independently of live decoder reads
- [`209c555c8d`](https://github.com/donwellsav/dwcue/commit/209c555c8dbf8f52a452e52c5e221c3c8ed08578) — Document bounded decoder reads and operator recovery limits
- [`09b94e7d2e`](https://github.com/donwellsav/dwcue/commit/09b94e7d2eda09a2e658790060176959bf349db1) — Isolate live cue reads from shared decoder capacity
- [`bb863fbbe9`](https://github.com/donwellsav/dwcue/commit/bb863fbbe94a268782ba2b5d24b218cc7019adf7) — Hold failed cues after sustained source starvation
- [`efc06a1716`](https://github.com/donwellsav/dwcue/commit/efc06a17166cb56a4d05a98fa2f751b91a0e0c6b) — Refuse busy failed-cue retries before Program preparation
- [`87bcd4695c`](https://github.com/donwellsav/dwcue/commit/87bcd4695c3bc1658782716f1e6e59ece57b5fad) — Retire active decoder workers without blocking cue removal
- [`dfcbf42ec8`](https://github.com/donwellsav/dwcue/commit/dfcbf42ec89cc95dbc1e083ec9e7853728d86bec) — Document corrected decoder fault containment and starvation recovery
- [`54ed4b0ce1`](https://github.com/donwellsav/dwcue/commit/54ed4b0ce1be3615b9899fb9c2ad57d903591d8b) — Keep loader metadata extraction outside project publication locks
- [`6ac9a26ee9`](https://github.com/donwellsav/dwcue/commit/6ac9a26ee93def317b9026a7a12c79e25ce5bf5d) — Retain stalled server ownership and bound Windows termination
- [`ad47b3ab20`](https://github.com/donwellsav/dwcue/commit/ad47b3ab20a9dacdbbd0421fd8bbf699bec32fe7) — Release engine ownership during native device start and cleanup
- [`9849546f3f`](https://github.com/donwellsav/dwcue/commit/9849546f3f0eee6f63c8ae770c39045d2dd31920) — Isolate native recovery and retirement from engine lifetime
- [`7442a6bfba`](https://github.com/donwellsav/dwcue/commit/7442a6bfba35712b376fbaf1a2d543e501c55748) — Give loader file work independent ownership and cancellable publication
- [`438de8b79b`](https://github.com/donwellsav/dwcue/commit/438de8b79b51d3df0a97ecad11ce166a177ce3fd) — Serialize managed engine lifecycle actions through shutdown
- [`2f793e06b1`](https://github.com/donwellsav/dwcue/commit/2f793e06b1308661fc4d38494b20533d3b347fda) — Release completed loader threads before bulk publication
- [`02449c5a19`](https://github.com/donwellsav/dwcue/commit/02449c5a19abbb00f8259da2f7b3ef40907fafcc) — Keep device discovery off live control and status workers
- [`db83bf7984`](https://github.com/donwellsav/dwcue/commit/db83bf7984497e525cf1dc91e578886d05b48e0b) — Skip unchanged native cue properties before decoder waits
- [`49944cc957`](https://github.com/donwellsav/dwcue/commit/49944cc957fc1e676d1f046dd1c92b99672e6c74) — Withdraw cues before waiting for owned decoder retirement
- [`2f372c21e6`](https://github.com/donwellsav/dwcue/commit/2f372c21e6111a5dc91f532da97fc98b98ccf279) — Keep native property publication outside project ownership
- [`72d55892a2`](https://github.com/donwellsav/dwcue/commit/72d55892a2580b568c43398e9f2f7dc9168efd01) — Target integration loader latch at the actual native decoder
- [`25dc4bd8ad`](https://github.com/donwellsav/dwcue/commit/25dc4bd8ad21d1c072a0fe242981924601c6e28e) — Refresh loader and driver workplan and operator manual
- [`1e96370f6a`](https://github.com/donwellsav/dwcue/commit/1e96370f6a6ab4ee9d49b6ff857a5a6518a23f54) — Set DonWells Cue version to 2.6.18
- [`ae3fdd9ba3`](https://github.com/donwellsav/dwcue/commit/ae3fdd9ba3ae7e7bfcb0af3fb78aa7c698682d75) — Gate website publication on verified release assets
- [`acec5fc394`](https://github.com/donwellsav/dwcue/commit/acec5fc394957f23460498929022c577ef14ee77) — Update existing operator manual for 2.6.18
- [`b66a527211`](https://github.com/donwellsav/dwcue/commit/b66a52721193c8e02e6e5672b132fcaad4f3613c) — Use the null audio backend for hosted Preview tests
- [`2cd4d116b2`](https://github.com/donwellsav/dwcue/commit/2cd4d116b28207f0747d7921d137d00aa7926c23) — Keep Crow patch bytes stable on Windows
- [`596f917e4e`](https://github.com/donwellsav/dwcue/commit/596f917e4ef7786d246abf05c1c30e49f9c707df) — Use the injected backend for named device lookup in tests
- [`e1cf27047d`](https://github.com/donwellsav/dwcue/commit/e1cf27047d22d6888a42351802812a21e57952c8) — Hold the replacement Preview load in cancellation tests
- [`484b623249`](https://github.com/donwellsav/dwcue/commit/484b6232495ff2ebf7e6b9d3d7ea6698a7103b4f) — Compile native test access consistently for MSVC
- [`8582433fa5`](https://github.com/donwellsav/dwcue/commit/8582433fa59126ab0aa6715cbfe2da5c57b60337) — Wait for actual sequencer progress in replay tests
- [`6ef5a18fe5`](https://github.com/donwellsav/dwcue/commit/6ef5a18fe5ac0c9a04ca7262f634e9b38cfed995) — Cache release dependencies with vcpkg file archives
- [`52f00b34a4`](https://github.com/donwellsav/dwcue/commit/52f00b34a448677370ed2dce4a9970b9bf206a3c) — Keep runtime media fixtures until native handles close
- [`dd107a761d`](https://github.com/donwellsav/dwcue/commit/dd107a761debcda75811262fcc47bca886a0ad49) — Serialize Windows Ninja links that share staged DLLs
- [`af5c67b7ee`](https://github.com/donwellsav/dwcue/commit/af5c67b7ee9aa0ad813de9d580ff2ae749226375) — Verify decoded PCM between concurrent seek bursts
- [`2c4a6dedee`](https://github.com/donwellsav/dwcue/commit/2c4a6dedee3f241b33bbfaf1f5cf3673e7725852) — Pace callbacks in the pause coherence test
- [`51c01e9ab9`](https://github.com/donwellsav/dwcue/commit/51c01e9ab9b1cd5b07f8baac4d8cd1c063a55876) — Bound native release test time
- [`5d6e7ca57a`](https://github.com/donwellsav/dwcue/commit/5d6e7ca57a1c4507ab748d092c51a05ba3ab2c32) — Measure decoder isolation at device cadence
- [`4e5855ada5`](https://github.com/donwellsav/dwcue/commit/4e5855ada5d9363b31e7d3863b6b9c96a92ebec6) — Honor engine shutdown before waiting on the render counter
- [`5e7eca6206`](https://github.com/donwellsav/dwcue/commit/5e7eca6206ba290dea812bb4a053624371cfa91c) — Update the operator manual and release workplan for the shutdown fix

## 2.6.17

Range: `v2.6.16..v2.6.17`. Tag commit: `82505580ccb6ae86ccb71e28264b6d4436641419`.

33 commits (including merges). Net source comparison: `git diff v2.6.16 v2.6.17`.

- [`b2d8456b4a`](https://github.com/donwellsav/dwcue/commit/b2d8456b4a92d9af03d6251899f958212453aa22) — Fix YouTube metadata buffering and modal overlap
- [`bd19196f85`](https://github.com/donwellsav/dwcue/commit/bd19196f853cc670a9fb7f062ee53144714b9b22) — Improve playlist control readability
- [`c21427e69f`](https://github.com/donwellsav/dwcue/commit/c21427e69f9b44cef062c13f03fd98d54bccfa3b) — Improve playlist text contrast over waveforms
- [`1bda08bac3`](https://github.com/donwellsav/dwcue/commit/1bda08bac39bac227259fe4baad84990be621fbd) — Add playlist text separation backdrop
- [`caac608e71`](https://github.com/donwellsav/dwcue/commit/caac608e7195fcf061be57b5b340e3444c4b4b51) — Tune waveform opacity and stop cue color
- [`1ed8573ea0`](https://github.com/donwellsav/dwcue/commit/1ed8573ea0895b81f658c117ad00b3cec5e0d549) — Increase playlist text and icon shadows
- [`55694181e4`](https://github.com/donwellsav/dwcue/commit/55694181e4c3558ca7599cde7e1473d4bb0ec415) — Strengthen playlist text and icon shadows
- [`d2fc60e6c1`](https://github.com/donwellsav/dwcue/commit/d2fc60e6c19686fafcbe426cf6625d34231d5ca6) — Add readable playlist cells
- [`64936abde0`](https://github.com/donwellsav/dwcue/commit/64936abde0819ed29c52a3edd8ddec71e842f6a4) — Refine playlist cells and next control
- [`6d5aab3dfc`](https://github.com/donwellsav/dwcue/commit/6d5aab3dfc77a2a932e2d3b3b042d7188aa0f01f) — Align playlist controls and expand cells
- [`8cf41a4c92`](https://github.com/donwellsav/dwcue/commit/8cf41a4c921c7d9e9a2cf24c6d9936a367a701f5) — Scale playlist button content
- [`1b4fc430c0`](https://github.com/donwellsav/dwcue/commit/1b4fc430c025891f522a56ae2f450c88d3b8f0ee) — Refine playlist number cell
- [`d4dc024973`](https://github.com/donwellsav/dwcue/commit/d4dc024973b91c20c89e425af507b812a08d8149) — Improve playlist number visibility
- [`2980b37ccd`](https://github.com/donwellsav/dwcue/commit/2980b37ccd1a408885d1f4569b4b05c0c7cf6658) — Normalize playlist cell visibility
- [`2bb25ddbe1`](https://github.com/donwellsav/dwcue/commit/2bb25ddbe12f2bfe7dcfb22cb8f9eb0c87363027) — Unify playlist label typography
- [`b3e9c08f81`](https://github.com/donwellsav/dwcue/commit/b3e9c08f812fee06d6993968f766a879dcf10794) — Tighten and reposition playlist cells
- [`4ea8fefe2e`](https://github.com/donwellsav/dwcue/commit/4ea8fefe2e749854b54de04e30a93469fc0f6d60) — Refine inactive Up Next control
- [`6c892987f7`](https://github.com/donwellsav/dwcue/commit/6c892987f735d26044131ef415ee2696cfeef2b8) — Set Up Next hover colors
- [`3b3eee581a`](https://github.com/donwellsav/dwcue/commit/3b3eee581a0dc3802b105c7e71b1a6810bdd2df7) — Move playlist preview control beside cue number
- [`4838cf2431`](https://github.com/donwellsav/dwcue/commit/4838cf24316e308335d260c93c8a0a8e8986b256) — Keep preview control normal-sized in Show Mode
- [`f590a28a38`](https://github.com/donwellsav/dwcue/commit/f590a28a38803c8bb07fb46c86c1c030d175839e) — Increase Show Mode playlist readability
- [`af317ab4be`](https://github.com/donwellsav/dwcue/commit/af317ab4be2a92a0296d7110f47a4a81ab43b2f4) — Keep playlist status indicators horizontal
- [`fe5c96275a`](https://github.com/donwellsav/dwcue/commit/fe5c96275a0aecb16ed998f00692c0a6011348b1) — Match playlist clock to countdown styling
- [`cd1f7e2fdf`](https://github.com/donwellsav/dwcue/commit/cd1f7e2fdf19b9ba1d58ade621e54db26e57fda2) — Reserve playlist clock space from state indicators
- [`5b0c6366eb`](https://github.com/donwellsav/dwcue/commit/5b0c6366ebad3fd4fafcb255240847ad6a0c92b0) — Reserve playback timer space for repeat state
- [`ccb04304d2`](https://github.com/donwellsav/dwcue/commit/ccb04304d2c0b4a1ed21b642abad2f0f76ee0d4b) — Match playback title and icon countdown colors
- [`e315f00db8`](https://github.com/donwellsav/dwcue/commit/e315f00db8ef27d5e4a676f396ea3b99d72b854d) — Reorder playlist transport controls
- [`d2a830bed6`](https://github.com/donwellsav/dwcue/commit/d2a830bed670c9abb53d9ce67b7acd647822052d) — Make playlist control lanes responsive
- [`86ade961b0`](https://github.com/donwellsav/dwcue/commit/86ade961b04646c080f26c6fb9674fd665a2598e) — Fix playlist cue restart
- [`d85a2ccbf2`](https://github.com/donwellsav/dwcue/commit/d85a2ccbf2c07f4c86f9795452f6942fc54355a8) — Normalize playlist stop and title cells
- [`a9de05e472`](https://github.com/donwellsav/dwcue/commit/a9de05e472fed697a33c7c34d27d018084bb607a) — Fix preview device routing
- [`f263f41b81`](https://github.com/donwellsav/dwcue/commit/f263f41b813a69607890b1107078bc202ead06c1) — chore: release 2.6.17
- [`82505580cc`](https://github.com/donwellsav/dwcue/commit/82505580ccb6ae86ccb71e28264b6d4436641419) — Merge pull request #25 from donwellsav/fix/youtube-import-and-modal-overlap

## 2.6.16

Range: `v2.6.15..v2.6.16`. Tag commit: `98aea2aca468bd232c3bbf695687bdc2ede6ef8b`.

4 commits (including merges). Net source comparison: `git diff v2.6.15 v2.6.16`.

- [`b8da385a27`](https://github.com/donwellsav/dwcue/commit/b8da385a27375ddf96b98054d16e837a6c9e6d8d) — fix(server): bound media range responses to stop io_context stalls
- [`39c31292ff`](https://github.com/donwellsav/dwcue/commit/39c31292ff22ea9f7935bba9cd47bc9fb4216242) — fix(client): resolve test-card config in dev (CJS-&gt;ESM bridge)
- [`5c26a31d24`](https://github.com/donwellsav/dwcue/commit/5c26a31d248a79a8987573ddab40108a2bfd99d8) — chore: release 2.6.16
- [`98aea2aca4`](https://github.com/donwellsav/dwcue/commit/98aea2aca468bd232c3bbf695687bdc2ede6ef8b) — Merge pull request #24 from donwellsav/release/2.6.16

## 2.6.15

Range: `v2.6.14..v2.6.15`. Tag commit: `30b135dab7dc521e899979a6627cb9b395ecfb31`.

11 commits (including merges). Net source comparison: `git diff v2.6.14 v2.6.15`.

- [`03949285f3`](https://github.com/donwellsav/dwcue/commit/03949285f3b31dc34b38cad885e276628fed7a31) — fix(engine): fence playback, ducking, cue behaviors and atomic saves
- [`7a0eee2168`](https://github.com/donwellsav/dwcue/commit/7a0eee21688e378e99a78b50c0c4ec414435bb65) — fix(client): preserve project ownership, recovery and live control safety
- [`1050236f54`](https://github.com/donwellsav/dwcue/commit/1050236f5482b3d26a20e2818ce2ac2d07388faa) — docs: document verified playback safety and project recovery contracts
- [`8ea1e9c6ee`](https://github.com/donwellsav/dwcue/commit/8ea1e9c6ee02414301947f210b35b4952aa5d254) — fix(client): remove redundant global master readout
- [`9e34831598`](https://github.com/donwellsav/dwcue/commit/9e348315980be19360acdc328467219a18a7e1de) — docs: expand illustrated operator manual with current-source evidence
- [`14386853f9`](https://github.com/donwellsav/dwcue/commit/14386853f942217775e0bc9a148ad6d7f77c6484) — feat(client): add interactive offline operator manual help
- [`1f3b3a9729`](https://github.com/donwellsav/dwcue/commit/1f3b3a97290501f98186fdf74d24d90f07cf2b7e) — chore: release 2.6.15
- [`f44897fa73`](https://github.com/donwellsav/dwcue/commit/f44897fa73dc1a5f054cb69ca5ba6f4af07a1228) — fix(server): make runtime test environment setup portable
- [`ddbd2ebec7`](https://github.com/donwellsav/dwcue/commit/ddbd2ebec7b62397cde024db0265d81711f1136e) — test(server): wait for async group transitions
- [`74b27659c5`](https://github.com/donwellsav/dwcue/commit/74b27659c57ae663c30dfa68f1c76f9244b011f1) — test(server): synchronize cue startup in runtime checks
- [`30b135dab7`](https://github.com/donwellsav/dwcue/commit/30b135dab7dc521e899979a6627cb9b395ecfb31) — Merge pull request #23 from donwellsav/release/2.6.15

## 2.6.14

Range: `v2.6.13..v2.6.14`. Tag commit: `1e33729b617fd6688a2bd40eb4384fa3b6059773`.

9 commits (including merges). Net source comparison: `git diff v2.6.13 v2.6.14`.

- [`b5205525f6`](https://github.com/donwellsav/dwcue/commit/b5205525f603956fabe6abb4747ab20f60de701d) — fix: restore console feedback and reliable cue persistence
- [`90bffb8003`](https://github.com/donwellsav/dwcue/commit/90bffb80037a72f78c3f0fae9ffef463f2801a3d) — fix: restore native playback liveness and video media contracts
- [`a1a911a6f8`](https://github.com/donwellsav/dwcue/commit/a1a911a6f8e11a301ef514fe8140b434be4a1af6) — fix: restore cue-colored playlist waveforms
- [`5e4637e055`](https://github.com/donwellsav/dwcue/commit/5e4637e0551873e5cb8981a0addca711c68ebafa) — fix: synchronize video output and correlate audio recovery outcomes
- [`fa200af603`](https://github.com/donwellsav/dwcue/commit/fa200af603c0cba26d5ed5ec1c8b0972ec48b0c3) — feat: route transient AV Sync diagnostics through native playback
- [`243757e173`](https://github.com/donwellsav/dwcue/commit/243757e17322038a22a4d9557b2e4b0171a5baa8) — feat: add source-faithful Kards diagnostics through Cue playback
- [`cb7016277c`](https://github.com/donwellsav/dwcue/commit/cb7016277c4f2a7b84b8364d71aa0449a0fb70aa) — chore: release 2.6.14
- [`60f2beef77`](https://github.com/donwellsav/dwcue/commit/60f2beef77b3f602073204970e2353761857b0bf) — test: support Node 20 release CI
- [`1e33729b61`](https://github.com/donwellsav/dwcue/commit/1e33729b617fd6688a2bd40eb4384fa3b6059773) — Merge pull request #22 from donwellsav/release/2.6.13

## 2.6.13

Range: `v2.6.12..v2.6.13`. Tag commit: `a8565cbcc23edf883bafba5de2aedee53cb5f71d`.

4 commits (including merges). Net source comparison: `git diff v2.6.12 v2.6.13`.

- [`bfec86bc93`](https://github.com/donwellsav/dwcue/commit/bfec86bc93dee04518052ebcdff0287e127edf9b) — fix: harden playback safety and local control
- [`b1fa4484a6`](https://github.com/donwellsav/dwcue/commit/b1fa4484a667bfcaae0f44440741cc9fa68fd6b4) — docs: add operator manual and refresh operating guides
- [`c43baa4c95`](https://github.com/donwellsav/dwcue/commit/c43baa4c9596c3e8e9702821a2bc072c74dfc517) — feat: release DonWells Cue 2.6.13
- [`a8565cbcc2`](https://github.com/donwellsav/dwcue/commit/a8565cbcc23edf883bafba5de2aedee53cb5f71d) — Merge pull request #21 from donwellsav/release/2.6.13

## 2.6.12

Range: `v2.6.11..v2.6.12`. Tag commit: `8e0664943a009e97cfd70a82901ebde74ba9af29`.

3 commits (including merges). Net source comparison: `git diff v2.6.11 v2.6.12`.

- [`347bd9fcae`](https://github.com/donwellsav/dwcue/commit/347bd9fcae38aeed3ca14cbb92a769f8bb015e69) — chore: release 2.6.12
- [`797c70a90f`](https://github.com/donwellsav/dwcue/commit/797c70a90f36d81798f30df17d6a673dd10cd5e9) — fix: keep Linux package update checks active
- [`8e0664943a`](https://github.com/donwellsav/dwcue/commit/8e0664943a009e97cfd70a82901ebde74ba9af29) — Merge pull request #20 from donwellsav/feature/video-playback

## 2.6.11

Range: `v2.6.10..v2.6.11`. Tag commit: `132693b3febed898ba6144f3e83a07fca50194f5`.

7 commits (including merges). Net source comparison: `git diff v2.6.10 v2.6.11`.

- [`b001922b86`](https://github.com/donwellsav/dwcue/commit/b001922b8636e258cb6074a9f13c685d3ce989ce) — docs: refresh video output and developer guides
- [`4feddca9ce`](https://github.com/donwellsav/dwcue/commit/4feddca9ce43d03f23fd2e560071e5382ea8ce86) — Merge pull request #17 from donwellsav/docs/video-output-safety
- [`f57b9e0d4d`](https://github.com/donwellsav/dwcue/commit/f57b9e0d4d94d5b3e4804c4a73f63e0c110f30d8) — feat(i18n): expose all languages in settings
- [`bd3d0dfb50`](https://github.com/donwellsav/dwcue/commit/bd3d0dfb500826cd53ab17b27192b0cb5155c411) — docs: explain app language selection
- [`5f6892cf74`](https://github.com/donwellsav/dwcue/commit/5f6892cf74d8b505d2db927ce847b0b4911d19f3) — Merge pull request #18 from donwellsav/feat/app-language-selector
- [`25116b015e`](https://github.com/donwellsav/dwcue/commit/25116b015ee4bba3bf98b34fa68aeebda8f67869) — chore: release 2.6.11
- [`132693b3fe`](https://github.com/donwellsav/dwcue/commit/132693b3febed898ba6144f3e83a07fca50194f5) — Merge pull request #19 from donwellsav/feat/app-language-selector

## 2.6.10

Range: `v2.6.9..v2.6.10`. Tag commit: `6bfc69e58d66f8bc2a47b32d0677c6886cddf79e`.

2 commits (including merges). Net source comparison: `git diff v2.6.9 v2.6.10`.

- [`b19ed72423`](https://github.com/donwellsav/dwcue/commit/b19ed724230206a57c0ef842bcf9b3acf5775a88) — fix(video): make output session-safe on Windows
- [`6bfc69e58d`](https://github.com/donwellsav/dwcue/commit/6bfc69e58d66f8bc2a47b32d0677c6886cddf79e) — Merge pull request #16 from donwellsav/fix/windows-video-output-safety

## 2.6.9

Range: `v2.6.8..v2.6.9`. Tag commit: `584f1b7af143e896ef8dbed2b7ab40e8218a1540`.

4 commits (including merges). Net source comparison: `git diff v2.6.8 v2.6.9`.

- [`6c5c0524f4`](https://github.com/donwellsav/dwcue/commit/6c5c0524f44e21e1a9c3f54a985aaff408d1ae7d) — docs: correct Video Output enable path and IPC table, document arm/font-scaling/shortcuts-bar
- [`9fcc8ba99a`](https://github.com/donwellsav/dwcue/commit/9fcc8ba99af115c1999c3125b56e8215ea5c3833) — feat(import): local video files in Import Media, YouTube retry-import with visible stage errors; docs refresh; 2.6.9
- [`edb4b739dd`](https://github.com/donwellsav/dwcue/commit/edb4b739dd1487bdde1966b93d0ca577edfec061) — fix(import): gate YouTube handoff on project-safe media readiness
- [`584f1b7af1`](https://github.com/donwellsav/dwcue/commit/584f1b7af143e896ef8dbed2b7ab40e8218a1540) — Merge pull request #15 from donwellsav/docs/refresh-268

## 2.6.8

Range: `v2.6.7..v2.6.8`. Tag commit: `74c7f86a97fc438050a0cf933eff03061c955ded`.

5 commits (including merges). Net source comparison: `git diff v2.6.7 v2.6.8`.

- [`3205fc0f5a`](https://github.com/donwellsav/dwcue/commit/3205fc0f5a9db369fffb71019518cf5bf52bee2f) — chore(scripts): un-stale two live-safety assertions for userData override + unified headless launcher
- [`a32f4bf8d3`](https://github.com/donwellsav/dwcue/commit/a32f4bf8d3879abbc4f71b1861fb99e615a56629) — Revert "feat(one-shots): rework arm safety as a latched, always-visible state"
- [`7e4efd8c9b`](https://github.com/donwellsav/dwcue/commit/7e4efd8c9bf4b01f9b663136b0e27e52b48f6ded) — feat(one-shots): per-cell arm with auto-disarm, Stop All fix, unified cells, font scaling
- [`d67edfe63b`](https://github.com/donwellsav/dwcue/commit/d67edfe63b59e9b905b0b3fee132c4cf4efd7b3c) — chore: release 2.6.8
- [`74c7f86a97`](https://github.com/donwellsav/dwcue/commit/74c7f86a97fc438050a0cf933eff03061c955ded) — Merge pull request #14 from donwellsav/feature/video-playback

## 2.6.7

Range: `v2.6.6..v2.6.7`. Tag commit: `e236ef1e57937abac0223ae33119898c67c58ec6`.

3 commits (including merges). Net source comparison: `git diff v2.6.6 v2.6.7`.

- [`76903c794e`](https://github.com/donwellsav/dwcue/commit/76903c794ed968c6d6848fb4f81fec6e3a0b5fdd) — fix(win+kbd): hide server console on Windows; stop Space/Enter hijack
- [`02bac28184`](https://github.com/donwellsav/dwcue/commit/02bac2818423c111e56a0f536dd6146f52ce0bb6) — chore: release 2.6.7
- [`e236ef1e57`](https://github.com/donwellsav/dwcue/commit/e236ef1e57937abac0223ae33119898c67c58ec6) — Merge pull request #13 from donwellsav/feature/video-playback

## 2.6.6

Range: `v2.6.5..v2.6.6`. Tag commit: `d352babca49f0b8acd08c807644297d1629ca974`.

3 commits (including merges). Net source comparison: `git diff v2.6.5 v2.6.6`.

- [`8d16919e9d`](https://github.com/donwellsav/dwcue/commit/8d16919e9d56e2de46a8a7e966aac49682c95f4d) — feat(one-shots): rework arm safety as a latched, always-visible state
- [`fa739876a8`](https://github.com/donwellsav/dwcue/commit/fa739876a89958b89493c6bc6201b6ca6a6f7618) — chore: release 2.6.6
- [`d352babca4`](https://github.com/donwellsav/dwcue/commit/d352babca49f0b8acd08c807644297d1629ca974) — Merge pull request #12 from donwellsav/feature/video-playback

## 2.6.5

Range: `v2.6.4..v2.6.5`. Tag commit: `f2849a45f7a28b6d688fbc036e5090327f840e5e`.

4 commits (including merges). Net source comparison: `git diff v2.6.4 v2.6.5`.

- [`2d7567b363`](https://github.com/donwellsav/dwcue/commit/2d7567b3634dc5a8be1174edd1743f5bd6dc6f3f) — refactor(midi): hoist arm composable out of pad dispatch
- [`7cb7a958dc`](https://github.com/donwellsav/dwcue/commit/7cb7a958dc0a845baefa5ffe0b90251cb953b6d3) — fix(level-check): move bar keys off the show-critical set
- [`644c50727e`](https://github.com/donwellsav/dwcue/commit/644c50727e3df0ec652f442be4d214770a89622b) — chore: release 2.6.5
- [`f2849a45f7`](https://github.com/donwellsav/dwcue/commit/f2849a45f7a28b6d688fbc036e5090327f840e5e) — Merge pull request #11 from donwellsav/feature/video-playback

## 2.6.4

Range: `v2.6.3..v2.6.4`. Tag commit: `6263a4b7f97d8f5ab9fff330ea7c71e0a4f40049`.

9 commits (including merges). Net source comparison: `git diff v2.6.3 v2.6.4`.

- [`c567384435`](https://github.com/donwellsav/dwcue/commit/c56738443583580ae87b4041739c128072ef8f61) — chore: start 2.6.4 development
- [`50b358dcfc`](https://github.com/donwellsav/dwcue/commit/50b358dcfcb790b2187d72f7fad4f925d165e5d0) — feat(ui): text-only header buttons, rename Project Settings to Settings
- [`21503bdf71`](https://github.com/donwellsav/dwcue/commit/21503bdf7170464d0d6213da15b97e0d340d2d5f) — feat(ui): confidence thumbnail beside header clocks, drop text labels
- [`9476594312`](https://github.com/donwellsav/dwcue/commit/947659431288d17c87f7b1cf85f1c8064104be45) — feat(ui): compact shortcuts reference bar pinned below workspace
- [`0a095bf4f9`](https://github.com/donwellsav/dwcue/commit/0a095bf4f945dbf62841a39a1310b48717de9f75) — feat(import): YouTube defaults to video, uncapped quality, auto-close import modals
- [`14181061f2`](https://github.com/donwellsav/dwcue/commit/14181061f2710171c6fa77bfd48751ed3f95f9ab) — feat(one-shots): new One Shots default to duck playback
- [`a4fd0608fe`](https://github.com/donwellsav/dwcue/commit/a4fd0608fe6e542acd6e76f227f4b48944706ab7) — feat(one-shots): show-mode arm-then-fire safety
- [`ea2f5d0d1f`](https://github.com/donwellsav/dwcue/commit/ea2f5d0d1f60e9033d692f25dae1f139ac96e3d1) — fix(one-shots): arm-safety CSS and MIDI pad gate
- [`6263a4b7f9`](https://github.com/donwellsav/dwcue/commit/6263a4b7f97d8f5ab9fff330ea7c71e0a4f40049) — Merge pull request #10 from donwellsav/feature/video-playback

## 2.6.3

Range: `v2.6.2..v2.6.3`. Tag commit: `85b98694b22354f5f89edf12d788d2675501a8bc`.

5 commits (including merges). Net source comparison: `git diff v2.6.2 v2.6.3`.

- [`7813df405f`](https://github.com/donwellsav/dwcue/commit/7813df405fd825524eb0e2bd4f747f47354eb941) — ci(smoke): degrade gracefully when macOS UI scripting wedges
- [`13296fe943`](https://github.com/donwellsav/dwcue/commit/13296fe943278cd7fd51e171f8b19e3c05217ecd) — Merge pull request #8 from donwellsav/feature/video-playback
- [`173388dbf9`](https://github.com/donwellsav/dwcue/commit/173388dbf95b53f2b5cc572b252244a0aa6b0577) — feat: output confidence monitor + level check soundcheck mode
- [`bb3a6b00d8`](https://github.com/donwellsav/dwcue/commit/bb3a6b00d8b304112b841e9dab786ca176c00407) — chore: release 2.6.3
- [`85b98694b2`](https://github.com/donwellsav/dwcue/commit/85b98694b22354f5f89edf12d788d2675501a8bc) — Merge pull request #9 from donwellsav/feature/video-playback

## 2.6.2

Range: `v2.6.1..v2.6.2`. Tag commit: `dad9824bacf7cccc0c93cf3e9d7b61a4174e9dc3`.

10 commits (including merges). Net source comparison: `git diff v2.6.1 v2.6.2`.

- [`50761124fb`](https://github.com/donwellsav/dwcue/commit/50761124fbaaaa6a4e20d6e466ba0ee4c7f280bb) — fix(dev): state viewer only broadcasts while a viewer is open
- [`ba60fcbf23`](https://github.com/donwellsav/dwcue/commit/ba60fcbf23bf6eba0e08dec37605a4133c28a5fc) — feat(ui): brand remaining surfaces — One Shots window, native About panel
- [`95a83dbb52`](https://github.com/donwellsav/dwcue/commit/95a83dbb5276e2a7791c713e684f33f94c1c9700) — feat(ui): Video Output toggle in the project header
- [`3fbac2f811`](https://github.com/donwellsav/dwcue/commit/3fbac2f811f7c2ec510dbf9bf70c0d96ad757e09) — docs(video): header Video Output toggle in lifecycle + UI surfaces table
- [`c91db28f82`](https://github.com/donwellsav/dwcue/commit/c91db28f827520ba11b168ee862aa7a64a0aed40) — Merge pull request #5 from donwellsav/feature/video-playback
- [`416f524c3e`](https://github.com/donwellsav/dwcue/commit/416f524c3e562b53662430d347440d3be49079cf) — ci(windows): validate graceful quit in packaged smoke test
- [`2ee6fd9047`](https://github.com/donwellsav/dwcue/commit/2ee6fd9047bc9f9c24c1db7199605a2fcfeff9d7) — Merge pull request #6 from donwellsav/feature/video-playback
- [`0159ef3c6c`](https://github.com/donwellsav/dwcue/commit/0159ef3c6c35d19e3924e9886f36a0ee02d0a42b) — chore(dev): log state-viewer close so broadcast gating is observable in dev logs
- [`78b8fe3327`](https://github.com/donwellsav/dwcue/commit/78b8fe33270f8e5876f6ae5ab6b94dfe24c5e730) — chore: release 2.6.2
- [`dad9824bac`](https://github.com/donwellsav/dwcue/commit/dad9824bacf7cccc0c93cf3e9d7b61a4174e9dc3) — Merge pull request #7 from donwellsav/feature/video-playback

## 2.6.1

Range: `v2.6.0..v2.6.1`. Tag commit: `6c27ce0aac55c165b43243c7e970b62522389ad3`.

16 commits (including merges). Net source comparison: `git diff v2.6.0 v2.6.1`.

- [`72face63df`](https://github.com/donwellsav/dwcue/commit/72face63df5aabc3e778d5a86619548a1efbfd05) — feat(client): skip server-choice screen, go straight to local
- [`20abf2c286`](https://github.com/donwellsav/dwcue/commit/20abf2c286e2cd8a32d2ee2ba6c0679ad6d22821) — Merge pull request #2 from donwellsav/feature/video-playback
- [`63884e2464`](https://github.com/donwellsav/dwcue/commit/63884e246429472630532690b48560336ab0f81a) — fix(client): selectable text, import authorization, Spotify modal accordion
- [`ffae1115fc`](https://github.com/donwellsav/dwcue/commit/ffae1115fc6e5f05de03b5186b216cddf646a5a5) — chore(electron): DWCUE_USERDATA env override for dev userData path
- [`610c55ad36`](https://github.com/donwellsav/dwcue/commit/610c55ad3650ef20166101e5daef58cff07a0129) — fix(video): restore active cue from playback snapshot in output window
- [`245bf0e14b`](https://github.com/donwellsav/dwcue/commit/245bf0e14b6365ae0ecd217a8d263587121364af) — fix(ui): drop question-mark help cursor from info badges
- [`f23ed8feeb`](https://github.com/donwellsav/dwcue/commit/f23ed8feebf70fe8a0c6e3d3c495cf3cc3d4d185) — fix(spotify): batch match + pipelined downloads for long playlists
- [`8a5efb0318`](https://github.com/donwellsav/dwcue/commit/8a5efb03187ff5846a0739c488b6cc8c1444b518) — feat(ui): strengthen DonWells branding, widen Project Settings dialog
- [`3ebfd37f88`](https://github.com/donwellsav/dwcue/commit/3ebfd37f887d9a3d709b62a38b1b6059426a79c3) — feat(ui): more DonWells branding across operator surfaces
- [`2585408c70`](https://github.com/donwellsav/dwcue/commit/2585408c709d4fc8564ef65774534ce71d84baf4) — feat(settings): Help and About tabs in Project Settings
- [`64356f619d`](https://github.com/donwellsav/dwcue/commit/64356f619d3533df229a5ad18e7d2411b14f2d98) — feat(settings): read-only shortcuts cheat sheet on Help tab
- [`b608b05cd9`](https://github.com/donwellsav/dwcue/commit/b608b05cd9221182fda795b6b90972a5fd3f1019) — Merge remote-tracking branch 'origin/main' into feature/video-playback
- [`f5d9da3bab`](https://github.com/donwellsav/dwcue/commit/f5d9da3bab6d06cfdb93ff3ccc78198481f30b2c) — chore: release 2.6.1
- [`056202cec7`](https://github.com/donwellsav/dwcue/commit/056202cec7c1c09a906373208642673a33fad847) — Merge pull request #3 from donwellsav/feature/video-playback
- [`ace85e7858`](https://github.com/donwellsav/dwcue/commit/ace85e7858640f3358a0fd191803acfdff171fa4) — fix(ci): skip interactive quit veto during packaged smoke test
- [`6c27ce0aac`](https://github.com/donwellsav/dwcue/commit/6c27ce0aac55c165b43243c7e970b62522389ad3) — Merge pull request #4 from donwellsav/feature/video-playback

## 2.6.0

Range: `v2.5.23..v2.6.0`. Tag commit: `8414e0346106806a25f6c4f2c18680a0dc857974`.

14 commits (including merges). Net source comparison: `git diff v2.5.23 v2.6.0`.

- [`3449cc3ea3`](https://github.com/donwellsav/dwcue/commit/3449cc3ea34eb2622d1645728bf806864815ede9) — docs: refresh signing status; update tap cask caveats template
- [`2f410509d9`](https://github.com/donwellsav/dwcue/commit/2f410509d93db282ad41e840eec3781a215d7908) — docs: video playback v1 spec — same-machine HDMI output, engine clock master, client chase sync
- [`4fa4eb9aa8`](https://github.com/donwellsav/dwcue/commit/4fa4eb9aa8ea4006c54a44248636e99a128688d9) — docs: fold deep-search findings into video spec (Inkue/FreeShow prior art, display-in-machine-config, GPU contention risk)
- [`1f91953f8d`](https://github.com/donwellsav/dwcue/commit/1f91953f8d07bbea1f5594e02d536823357947dd) — docs: fix chase-list numbering in video spec
- [`1008d86ed5`](https://github.com/donwellsav/dwcue/commit/1008d86ed50792b50f9fa748f8347deec8113f0d) — fix(server): restore CORS preflight headers under Crow auto-OPTIONS
- [`53cc5a86f8`](https://github.com/donwellsav/dwcue/commit/53cc5a86f86543b761519cebe9d3c97e16e5dbde) — chore(locales): backfill missing keys from en.json (pre-existing drift)
- [`149f70a04c`](https://github.com/donwellsav/dwcue/commit/149f70a04cb12c4ce1a9c0e9d30cffb96039540a) — feat(client): video output window skeleton (slice 1)
- [`f690d3d6f7`](https://github.com/donwellsav/dwcue/commit/f690d3d6f7a39605e1575604e55ec6bb6c2ec2e6) — feat(video): slice 2 — cue model + server video-stream probe + import
- [`942f88936b`](https://github.com/donwellsav/dwcue/commit/942f88936b44a3255cc33384f2e7374469a03735) — feat(video): slice 3 — playback, chase sync, image layers, silent-video transport
- [`0d547007bc`](https://github.com/donwellsav/dwcue/commit/0d547007bc395149b644a52286358b5ca17a5f82) — feat(video): slice 4 — per-cue image picker, playlist badges, network-UI gate, CI self-test
- [`19c711e338`](https://github.com/donwellsav/dwcue/commit/19c711e338377c7e9e2a7bb6d0e74564f44e60a5) — feat(client): output fullscreen toggle, YouTube video import, Spotify fix
- [`9f795970b5`](https://github.com/donwellsav/dwcue/commit/9f795970b5feb44ba769107c6749f240af118f67) — refactor(client): queue-format labels via computed map
- [`2cf096804a`](https://github.com/donwellsav/dwcue/commit/2cf096804a7c98e62e1a83747c70cb9245311cfd) — Merge pull request #1 from donwellsav/feature/video-playback
- [`8414e03461`](https://github.com/donwellsav/dwcue/commit/8414e0346106806a25f6c4f2c18680a0dc857974) — chore: release 2.6.0

## 2.5.23

Range: `v2.5.22..v2.5.23`. Tag commit: `640bb5158a6105cc59890a820c89fdc208b8b564`.

5 commits (including merges). Net source comparison: `git diff v2.5.22 v2.5.23`.

- [`163a04f1ac`](https://github.com/donwellsav/dwcue/commit/163a04f1acfe4e5e046510d1069f5e8fea70b4e0) — docs: add zero-warning curl installer and dual-arch tap notes
- [`148a73e7d7`](https://github.com/donwellsav/dwcue/commit/148a73e7d7a6f32758705314c04c0c7c6a7bb66a) — ci: sign and notarize macOS builds when MAC_CSC secrets exist
- [`0301d0d618`](https://github.com/donwellsav/dwcue/commit/0301d0d618ab734d58654b38395f342f28ea5bfb) — chore: release 2.5.23
- [`29dcaa58d5`](https://github.com/donwellsav/dwcue/commit/29dcaa58d5784435c627cb24836b021c1b0bf535) — ci: pass electron-builder config explicitly; fix mac.notarize/identity semantics
- [`640bb5158a`](https://github.com/donwellsav/dwcue/commit/640bb5158a6105cc59890a820c89fdc208b8b564) — docs: macOS builds are now Developer ID signed and notarized

## 2.5.22

Range: `v2.5.21..v2.5.22`. Tag commit: `8b798381f90f8515ad3eea6cd435773f43419e54`.

8 commits (including merges). Net source comparison: `git diff v2.5.21 v2.5.22`.

- [`775ac01256`](https://github.com/donwellsav/dwcue/commit/775ac01256d59ed185a46ff89b466cdca543a930) — Checkpoint app and cross-Mac packaging
- [`0a42c1ae3c`](https://github.com/donwellsav/dwcue/commit/0a42c1ae3c34e9b391a67955342d84a858632a2f) — Add Homebrew tap distribution: auto-bump cask on release + brew install docs
- [`c0f26313de`](https://github.com/donwellsav/dwcue/commit/c0f26313de7b20585d527339b91060dd107eb6df) — README: document macOS 15+ Gatekeeper dialog and Open Anyway bypass
- [`e7e5778e80`](https://github.com/donwellsav/dwcue/commit/e7e5778e806ab99ba48e595a660b898db504b545) — README: complete Open Anyway flow with Touch ID step (verified on macOS 26)
- [`81622a68c2`](https://github.com/donwellsav/dwcue/commit/81622a68c2a7a6eb23534cb505164aec7eec084f) — ci: upload macOS downloads to dwcue.com R2 on release
- [`559e1e97c4`](https://github.com/donwellsav/dwcue/commit/559e1e97c4999212c62621c18bcfbdea962126b1) — chore: release 2.5.22
- [`fcfac98dc4`](https://github.com/donwellsav/dwcue/commit/fcfac98dc4a104630e0c8b10e8314cc200386b26) — docs: match in-DMG first-launch steps to macOS 26 dialog labels
- [`8b798381f9`](https://github.com/donwellsav/dwcue/commit/8b798381f90f8515ad3eea6cd435773f43419e54) — ci: make macOS Intel leg best-effort so it cannot block releases

## 2.5.21

Range: `v2.5.19..v2.5.21`. Tag commit: `b250b1cf1707e118c6944d40be26336460d1815f`.

1 commits (including merges). Net source comparison: `git diff v2.5.19 v2.5.21`.

- [`b250b1cf17`](https://github.com/donwellsav/dwcue/commit/b250b1cf1707e118c6944d40be26336460d1815f) — fix: serve working macOS downloads from site

## 2.5.19

Range: `v2.5.18..v2.5.19`. Tag commit: `28b8770e5e970f58cdbee57d1a76494b416aeca3`.

1 commits (including merges). Net source comparison: `git diff v2.5.18 v2.5.19`.

- [`28b8770e5e`](https://github.com/donwellsav/dwcue/commit/28b8770e5e970f58cdbee57d1a76494b416aeca3) — fix: ship valid ad-hoc macOS package

## 2.5.18

Range: `v2.5.17..v2.5.18`. Tag commit: `6901a54c34730aebecb002da0400eb8d8f82fc3f`.

14 commits (including merges). Net source comparison: `git diff v2.5.17 v2.5.18`.

- [`5cf3b5a877`](https://github.com/donwellsav/dwcue/commit/5cf3b5a877aeeb95157dc5a92996d4daebeb57ac) — feat: make one shots an independent permanent grid
- [`8e0537eb64`](https://github.com/donwellsav/dwcue/commit/8e0537eb64d8ed309a29a600d4129f2f2f709a02) — chore: release 2.5.16
- [`b90a055c31`](https://github.com/donwellsav/dwcue/commit/b90a055c3122662a98b22b05b2eecba262e850bc) — fix: let one shot warnings be cleared
- [`a8ce1eccb1`](https://github.com/donwellsav/dwcue/commit/a8ce1eccb19771ba7f131d6599f0b4ef8dbed6b7) — polish: refine one shot cell controls
- [`180b49659b`](https://github.com/donwellsav/dwcue/commit/180b49659bfe9fdb29197a5abd6d07a27d83f09f) — feat: support drag and drop between one shots and playlist
- [`d5dd3f226a`](https://github.com/donwellsav/dwcue/commit/d5dd3f226a317f8ed40dab4cb461ffe292534bf6) — chore: release 2.5.17
- [`4c4fc858c6`](https://github.com/donwellsav/dwcue/commit/4c4fc858c61dcad3a29df5dc3e7cd71fb6c8439f) — feat: publish fresh DonWells Cue website
- [`7e64594d33`](https://github.com/donwellsav/dwcue/commit/7e64594d33cee581fb06f117bc7ab88bb85f08aa) — fix: remove decorative site affordance
- [`2d6a57b77a`](https://github.com/donwellsav/dwcue/commit/2d6a57b77a29f21cadc608cb1d4532c6910df2ce) — docs: refresh published site metadata
- [`53f059eea2`](https://github.com/donwellsav/dwcue/commit/53f059eea26b2c6f9e556762aedcdc2ce3cf7c80) — fix: make locale menu work on every site host
- [`c582c2793c`](https://github.com/donwellsav/dwcue/commit/c582c2793cd84c341844a0d75a149d0a827afef0) — fix: use DonWells Cue site icon
- [`11e9e9d634`](https://github.com/donwellsav/dwcue/commit/11e9e9d634e847f8028b4f949b7a27e7c6335c93) — fix: bust stale site favicon cache
- [`3dabfd2bef`](https://github.com/donwellsav/dwcue/commit/3dabfd2bef88f4f87c2812ad938e3f46983be83d) — fix: compact show mode one shot cells
- [`6901a54c34`](https://github.com/donwellsav/dwcue/commit/6901a54c34730aebecb002da0400eb8d8f82fc3f) — chore: release 2.5.18

## 2.5.17

Range: `v2.5.15..v2.5.17`. Tag commit: `eff871736e7dcb59d4fed3be01cff3a0964575db`.

0 commits (including merges). Net source comparison: `git diff v2.5.15 v2.5.17`.
