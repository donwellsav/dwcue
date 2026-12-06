// ============================================================================
// liveplay/core/project_state.hpp
// ----------------------------------------------------------------------------
// The master state holder. Owns the high-level project document — cue list,
// cue metadata, mixer channel layout, routing matrix, master-bus device
// assignments — and provides JSON serialisation/deserialisation. The
// AudioEngine remains the authoritative source for *audio* state (what's
// currently playing, real-time meter values); ProjectState owns the
// *project document* (what cues exist, how they're wired up).
//
// On load(), the ProjectState walks the document and instructs the
// AudioEngine to mirror it (load cues, create mixer channels, wire routes).
//
// Native persistence uses .dwcue JSON.
// In-memory server routing documents remain supported.
// ============================================================================
#pragma once

#include "liveplay/audio/engine.hpp"
#include "liveplay/audio/types.hpp"
#include "liveplay/core/show_backups.hpp"

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <filesystem>
#include <functional>
#include <mutex>
#include <nlohmann/json.hpp>
#include <optional>
#include <string>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace liveplay::core {

using json = nlohmann::json;

namespace detail {

// Runtime ids are session-local. Persist a unique catalog name; never guess
// between duplicate names or route a disconnected output to another device.
inline const audio::DeviceInfo* resolve_output_device(
    const std::string& selection, const std::vector<audio::DeviceInfo>& devices) {
    if (selection.empty()) return nullptr;
    const audio::DeviceInfo* opened_id = nullptr;
    const audio::DeviceInfo* named = nullptr;
    bool ambiguous_name = false;
    for (const auto& device : devices) {
        if (!device.is_available) continue;
        if (device.is_open && device.id.value == selection) {
            if (opened_id) return nullptr;
            opened_id = &device;
        }
        if (device.display_name == selection) {
            ambiguous_name = named != nullptr;
            named = &device;
        }
    }
    return opened_id ? opened_id : ambiguous_name ? nullptr : named;
}

// The open stream a chosen output may reuse. Never the System Default one:
// the OS moves that stream when the computer's default output changes.
inline std::optional<audio::DeviceId> reusable_open_output(const audio::DeviceInfo& device) {
    if (!device.is_open || device.follows_default) return std::nullopt;
    return device.id;
}

// Generation tokens fence sequencer work copied for unlocked dispatch from a
// later replay/cancellation of the same logical cue. Guarded by the owning
// ProjectState's sequencer mutex.
class PlaybackGenerationFence {
public:
    using Generation = std::uint64_t;

    [[nodiscard]] Generation begin(const std::string& uuid) {
        const auto generation = ++next_;
        current_[uuid] = generation;
        return generation;
    }

    [[nodiscard]] bool is_current(const std::string& uuid,
                                  Generation generation) const {
        const auto it = current_.find(uuid);
        return it != current_.end() && it->second == generation;
    }

    void cancel(const std::string& uuid) { current_.erase(uuid); }
    void cancel_all() { current_.clear(); }

    [[nodiscard]] bool claim_terminal(const std::string& uuid,
                                      Generation generation) {
        const auto it = current_.find(uuid);
        if (it == current_.end() || it->second != generation) return false;
        current_.erase(it);
        return true;
    }

private:
    Generation next_ = 0;
    std::unordered_map<std::string, Generation> current_;
};

[[nodiscard]] inline bool should_consume_group_override(
    const std::string& armed_uuid, const std::string& group_uuid,
    bool any_child_started) noexcept {
    return any_child_started && armed_uuid == group_uuid;
}

[[nodiscard]] inline bool same_media_identity(
    const std::filesystem::path& lhs,
    const std::filesystem::path& rhs) noexcept {
    return lhs.lexically_normal() == rhs.lexically_normal();
}

struct MediaPaths {
    std::filesystem::path preferred;
    std::filesystem::path fallback;
    bool operator==(const MediaPaths&) const = default;
};

} // namespace detail

struct CueMeta {
    audio::CueId             id;
    std::string              display_name;
    std::filesystem::path    file_path;
    std::string              artist;          // populated by TagLib (M4)
    std::string              title;           // populated by TagLib (M4)
    double                   duration_seconds = 0.0;
    float                    gain_db          = 0.0f;
    std::chrono::milliseconds fade_in_ms  {0};
    std::chrono::milliseconds fade_out_ms {0};
    bool                     ltc_enabled = false;
    int                      ltc_frame_rate_index = 4;     // 30 fps
    std::chrono::nanoseconds ltc_offset_ns{0};
    std::string              ltc_start_timecode{"00:00:00:00"};
};
struct DiagnosticCueResult {
    audio::CueId cue_id;
    std::string  error;
};

struct MixerChannelMeta {
    audio::MixerChannelId id;
    std::string           display_name;
    float                 gain_db = 0.0f;
    bool                  muted   = false;
    bool                  soloed  = false;
};

struct RouteSendV2 {
    audio::ChannelIndex source_channel;
    audio::MixerChannelId destination_mixer;
    float gain_db;
    // Destination strip lane (0 = L, 1 = R); kAllMixerLanes = every lane.
    // Documents written before lanes existed load as kAllMixerLanes, which
    // reproduces the old mono-bus behaviour.
    audio::ChannelIndex lane = audio::kAllMixerLanes;
};

struct MixerToMasterV2 {
    audio::MixerChannelId mixer;
    audio::MasterChannelIndex master_channel;
    float gain_db;
    // Source strip lane feeding the master; kAllMixerLanes = sum of lanes.
    audio::ChannelIndex lane = audio::kAllMixerLanes;
};

struct MasterAssignment {
    audio::MasterChannelIndex master_channel;
    audio::DeviceId device;
    audio::ChannelIndex hw_channel;
};

// Describes issues detected and fixed when loading a corrupt project.
struct RepairInfo {
    bool repaired = false;
    std::vector<std::string> issues;
};

class ProjectState {
public:
    explicit ProjectState(audio::AudioEngine& engine);
    ~ProjectState();

    // Load a canonical project file (.dwcue JSON). Returns true on success. On
    // failure, the previous state is preserved. `require_idle` additionally
    // refuses, without disturbing anything, while a cue is on air or audio is
    // still loading; the check is made under the playback lifecycle lock, so
    // no cue can start between the check and the switch.
    bool load(const std::filesystem::path& path,
              std::chrono::steady_clock::time_point deadline = std::chrono::steady_clock::time_point::max(),
              const std::string& expected_session = {}, json* loaded_header = nullptr,
              bool require_idle = false);
    // Order all writes, but leave playback and other show operations unlocked
    // during disk I/O. A stale save cannot change the current show's metadata.
    // The file about to be overwritten is first copied into the show's Backups
    // folder when the automatic-backup rules call for it (show_backups.hpp); a
    // failed backup is logged and never fails the save.
    bool save(const std::filesystem::path& path, const json* replacement = nullptr,
              std::filesystem::path* published_path = nullptr, const std::string& expected_session = {});

    // Replace state from an in-memory JSON document. Same semantics as load.
    bool load_from_json(const json& doc, const std::filesystem::path& project_path = {},
                        std::chrono::steady_clock::time_point deadline = std::chrono::steady_clock::time_point::max(),
                        const std::string& expected_session = {}, json* loaded_header = nullptr,
                        bool require_idle = false);

    // ---- Automatic show-file backups (core/show_backups.hpp) --------------
    // The open show's backups, newest first. Empty when no saved show is open.
    std::vector<show_backups::BackupEntry> list_show_backups() const;

    enum class RestoreBackupStatus {
        Restored,
        SessionChanged,  // another show was opened meanwhile
        InvalidName,     // not one of this show's backups
        Busy,            // a cue is on air or audio is still loading
        InvalidBackup,   // the backup cannot be read as a show
        Failed,          // storage error; the show is unchanged
    };
    struct RestoreBackupResult {
        RestoreBackupStatus status = RestoreBackupStatus::Failed;
        std::string message;      // plain text for the operator when not Restored
        json header;              // header_document() of the reloaded show
        std::string undo_backup;  // backup holding the show file as it was before
    };
    // Replace the open show file with one of its backups and reload it through
    // load(). The current file is backed up first, whatever the five-minute
    // rule says, so the restore can be undone. Refused while the show is busy.
    // Ordered with save() by the save mutex; on any failure nothing changes.
    RestoreBackupResult restore_show_backup(const std::string& backup_name,
                                            const std::string& expected_session = {});
    // Why a backup cannot be restored right now, in plain words; empty when
    // nothing is on air and audio has finished loading.
    std::string restore_blocker();

    // Returns and clears any repair info recorded during the last load /
    // load_from_json call. The repair has already been applied in memory;
    // call save() if the caller wants to persist it.

    // Re-run validation + repair on the in-memory document and return the
    // result. Useful when the caller wants to trigger an explicit repair
    // after the fact. Does NOT save to disk.
    RepairInfo repair_project();

    // Serialise the engine-facing portion (cues/mixers/routing).
    json to_json() const;

    // Return the full client-side project document — items, groups, QuickPlays,
    // theme, hotkeys, settings — as last seen / mutated. Includes engine
    // state where useful (cue_id linkage). Use this in /api/project so the
    // client can render the whole project from a single GET.
    json full_document() const;

    // Lightweight header for the project: everything *except* the items
    // tree. Lets the client paint the workspace shell (theme, settings,
    // QuickPlay slots, project name) before the (potentially large) items
    // array has even started downloading. `itemCount` is the number of
    // top-level items the client can expect from /api/project/items.
    json header_document() const;

    // Return a page of top-level items in document order. `offset` and
    // `limit` are clamped to the valid range. Items are decorated with
    // their server-side `cueId` exactly as `full_document()` does, and
    // groups carry their full `children` tree (groups are usually small;
    // we don't paginate within them).
    json items_page(std::size_t offset, std::size_t limit) const;

    // Replace the full project document. The server extracts audio items
    // (uuid → file path) and re-mirrors them onto the engine. Other fields
    // are stored verbatim for the client to read back.
    bool replace_full_document(const json& doc, bool new_session = true);

    // Path to the open canonical project file (.dwcue), if any. Empty if the
    // project is in-memory only.
    std::filesystem::path project_file_path() const;
    void set_project_file_path(std::filesystem::path p);
    std::string project_session_id() const;
    std::unique_lock<std::recursive_mutex> lock_project_session(const std::string& expected);

    // Prepare the system output on the routing worker once controls can connect.
    void prepare_startup_output();

    // Clear everything and rewind the AudioEngine to an empty graph.
    void reset();

    // ---- High-level mutations --------------------------------------------
    // Wraps engine + state updates atomically so REST handlers can call a
    // single method.
    audio::CueId add_cue_from_file(const std::filesystem::path& file,
                                   std::string display_name = "");
    // Load a fresh, runtime-only AV-sync cue. Unlike add_cue_from_file(), this
    // never de-duplicates against project items and never mutates document_.
    // A non-empty owned_file is deleted when the cue is removed, the project
    // resets, or ProjectState is destroyed.
    DiagnosticCueResult add_av_sync_diagnostic_cue(
        const std::filesystem::path& file,
        const std::string& output_device_id,
        std::filesystem::path owned_file = {});
    void remove_cue(const audio::CueId& id);
    void rename_cue(const audio::CueId& id, std::string new_name);
    void set_cue_gain_db(const audio::CueId& id, float db);
    void set_cue_fade_in (const audio::CueId& id, std::chrono::milliseconds d);
    void set_cue_fade_out(const audio::CueId& id, std::chrono::milliseconds d);
    void set_cue_ltc(const audio::CueId& id, bool enabled, int fps_index,
                     std::chrono::nanoseconds offset);

    // ---- Item-level operations (mirror the client's Project model) -------
    // Insert/update/remove an item in the document, and keep the engine in
    // sync for audio items. `parent_uuid` empty = top level; non-empty =
    // child of that group. `quick_play_only` routes the item into the document's
    // separate `quickPlayItems` array (QuickPlays, not the playlist) so a
    // QuickPlay cue never leaks into the playlist tree. Returns the cue_id
    // of the newly engine-loaded audio item, or empty for groups / on failure.
    //
    // The returned CueId is valid immediately, but the audio decode happens on
    // a background loader thread: adding a large or network-mounted file must
    // never stall play_item / stop / state requests (#43). The cue appears in
    // list_cues()/find_cue() straight away; the engine's PlaybackItem shows up
    // when the decode finishes. play_item() waits for a still-loading cue's own
    // decode (and only that one), so an immediate play after add still works.
    audio::CueId add_item(const json& item, const std::string& parent_uuid = "",
                          bool quick_play_only = false);
    bool         update_item(const std::string& uuid, const json& patch,
                             std::unique_lock<std::recursive_mutex>* project_lock = nullptr);
    bool         remove_item(const std::string& uuid);

    // Reorder a top-level / inside-group sequence. `uuids` is the desired
    // ordering of items at the target level. `parent_uuid` empty = top-level.
    bool         reorder_items(const std::vector<std::string>& uuids,
                               const std::string& parent_uuid = "");
    json         shuffle_items(const std::vector<std::string>& before, const std::string& parent_uuid);

    // Find an audio item's file path by uuid (for engine play hookups etc.).
    std::optional<std::filesystem::path> resolve_item_path(const std::string& uuid) const;
    // Runtime firing order for an item, assigned by play_item(). Missing until
    // the item has been triggered during this project session.
    std::optional<long long> item_trigger_seq(const std::string& uuid) const;
    // Find the engine cue id associated with an item uuid.
    std::optional<audio::CueId> item_to_cue_id(const std::string& uuid) const;
    // Reverse lookup: which project item (if any) owns this engine cue?
    // Used by the WS handler to route low-level play(cue_id) calls through
    // play_item() so duckingBehavior / inPoint / endBehavior take effect.
    std::optional<std::string> cue_to_item_uuid(const audio::CueId& id) const;

    // Play an item by uuid, applying its duckingBehavior to currently-playing
    // cues. Returns false if the item is not loaded into the engine.
    //   * stop-all   → stop every other playing cue (honours their fade-out)
    //   * duck-others → lower other cues' gain by duckLevel (linear)
    //   * no-ducking → leave other cues alone
    // Also honours inPoint (seeks before play) and outPoint (engine returns to
    // the same fade-out path when the playhead reaches it).
    //
    // `fade_in_override_sec` (>= 0) replaces the item's own play-fade for this
    // play only — used by the crossfade path so the incoming cue fades in over
    // the crossfade window regardless of its configured playFade. The override
    // is transient (play() captures the fade duration synchronously, so the
    // stored value is restored immediately afterward).
    // `exclude_from_ducking`, when non-empty, is a cue that this play's ducking
    // must leave untouched — used by the crossfade so the outgoing cue keeps the
    // engine-owned fade the sequencer already started instead of being hard-cut.
    // `start_position_override_sec` (>= 0) starts this play at that file
    // position, clamped to the item's In/Out range. Ordinary plays omit it and
    // retain the configured In point.
    bool play_item(const std::string& uuid,
                   double fade_in_override_sec = -1.0,
                   const audio::CueId& exclude_from_ducking = audio::CueId{},
                   double start_position_override_sec = -1.0,
                   std::optional<std::uint64_t> expected_stop_revision = std::nullopt,
                   json* playback_instance = nullptr);
    // A stale audition stop is a successful no-op, never a stop of a later pass.
    bool stop_item_instance(const std::string& uuid, long long trigger_seq,
                            const std::string& project_session);
    std::uint64_t playback_intent_revision();
    bool resume_item(const std::string& uuid, double position_sec,
                     std::uint64_t expected_intent_revision);
    // A replacement preserves group runs containing its target and does not arm a manual-stop successor.
    bool stop_item(const std::string& uuid, const std::string& replacement_uuid = {});
    // Serialize Pause/Resume with copied sequencer actions.
    bool set_item_paused(const std::string& uuid, bool paused,
                         std::optional<std::uint64_t> expected_stop_revision = std::nullopt);
    // Arm a currently-playing looping item to finish its present pass and then
    // advance once. This is runtime-only: the project document's endBehavior is
    // never modified, and replaying the item restores its saved loop behavior.
    // Returns false when uuid is not an active, sequenced loop or is already armed.
    bool cue_to_continue(const std::string& uuid,
                         std::optional<std::uint64_t> expected_stop_revision = std::nullopt);
    // Operator toggle for Cue to Continue on the pass that is playing now.
    // follow=true arms it (or lifts an earlier cancel); follow=false un-arms it,
    // or cancels a QuickPlay's authored Play Next for this pass only. The
    // project document is never modified. Every accepted change is fanned out
    // to clients as a cue_follow_set patch.
    bool set_cue_follow(const std::string& uuid, bool follow,
                        std::optional<std::uint64_t> expected_stop_revision = std::nullopt);
    // "armed", "suppressed", or empty when the playing pass follows its
    // authored ending. Empty for items that are not playing.
    std::string cue_follow_state(const std::string& uuid);

    // Stop every cue for the global "Stop All" command. When `fade_ms` is
    // provided it is used directly; when omitted the project-wide
    // settings.stopAllFadeMs (default 1000 ms) applies. The resolved fade wins
    // over every per-track fade-out (global fade always wins); a resolved fade
    // of 0 is an instant panic stop.
    void stop_all_cues(std::optional<long long> fade_ms = std::nullopt);
    std::uint64_t stop_revision() const noexcept { return stop_revision_.load(); }

    // Trigger an item by uuid: audio items go through play_item; group items
    // are dispatched per their startBehavior (play-first / play-all),
    // mirroring the client's triggerGroup() logic. The crossfade args are
    // forwarded to play_item (and to recursive group triggers).
    bool trigger_item(const std::string& uuid,
                      double fade_in_override_sec = -1.0,
                      const audio::CueId& exclude_from_ducking = audio::CueId{},
                      bool consume_armed_override = true,
                      std::optional<std::uint64_t> expected_stop_revision = std::nullopt);

    // Resolve an index path (array of child indices) to an item uuid,
    // descending into group `children` at each level. Mirrors the client's
    // findItemByIndex / endBehavior.targetIndex semantics: e.g. {1, 11} means
    // top-level item 1 (the 2nd item — a group), then its child 11 (the 12th).
    // Returns an empty string if the path is empty or out of range.
    // Thread-safe wrapper around the internal resolver.
    std::string item_uuid_by_index(const std::vector<int>& path) const;

    // User-set "Up Next" override. When the currently-playing item ends with
    // endBehavior.action == "next", this uuid is consumed (and cleared)
    // before falling back to the static sibling order. Pass empty string to
    // clear without consuming. Safe to call at any time.
    //
    // `manual` records WHO armed it. An operator-set arming (the default —
    // every client/REST call means the operator picked it) is sticky: the
    // server's own auto-arming never clobbers it. An arming the server derived
    // itself (arm_next_after_stop / arm_first_item_on_open) passes false, so a
    // later auto-arm may replace it once it goes stale. Without this
    // distinction, an auto-arming left over from "open project" or from an
    // earlier stop blocked ALL subsequent auto-arming — e.g. jumping into a
    // group left "Up Next" stuck on the old item and never armed the group's
    // 2nd child when its 1st finished.
    [[nodiscard]] bool set_next_item_override(const std::string& uuid,
                                              bool manual = true);
    // Current "Up Next" override, or empty if none. Used by the control
    // server to seed newly-connected clients with the live override state.
    std::string next_item_override() const;

    // ---- Show-control surface (shared operator UI state) -----------------
    // The server owns the operator-facing UI state that every client AND
    // every control surface has to agree on: which playlist item is selected,
    // whether Show Mode is engaged, and the display locale. Clients push
    // changes here and re-render from the broadcast, so a Companion button and
    // the on-screen playlist can never disagree about what is selected.
    // Each setter returns true when the value actually changed (no-ops are
    // never broadcast) and fans the change out via the ui_state_broadcaster.

    // uuid of the selected playlist item, or empty when nothing is selected.
    std::string selected_item_uuid() const;
    // Select an item by uuid. Pass an empty string to clear the selection.
    bool set_selected_item(const std::string& uuid);
    // Move the selection `delta` places through the flattened playlist — the
    // same depth-first order (group node, then its children) that the client's
    // Select Up / Select Down keys walk. The ends clamp rather than wrap.
    // Returns the newly selected uuid, or empty when the playlist has no items.
    //
    // With nothing selected, `anchor_candidates` (the items currently playing)
    // supplies the notional current position and the step is taken from there,
    // so a control surface pressing Select Down mid-show lands on the cue
    // *after* the one that's playing rather than jumping back to the top of the
    // playlist. When several are playing we take the one furthest down the
    // playlist — a show advances downward, so that's the operator's position.
    // With nothing selected and nothing playing, the step starts from the top.
    std::string step_selection(int delta,
                               const std::vector<std::string>& anchor_candidates = {});

    // Show Mode: the simplified, touch-friendly playback view. Server-owned so
    // a Companion button, a tablet and the operator's laptop stay in step.
    bool show_mode() const;
    void set_show_mode(bool enabled);
    bool toggle_show_mode();   // returns the resulting state

    // Display locale (a code from the client's locale set, e.g. "en", "el").
    // Mirrored so control surfaces can label their own buttons in the
    // operator's language.
    std::string ui_locale() const;
    void set_ui_locale(const std::string& code);

    // Install a callback invoked whenever any of the above changes. Called
    // with a complete doc_patch payload, with no ProjectState lock held. The
    // control server installs this to fan the change out to every client.
    void set_ui_state_broadcaster(std::function<void(const json&)> cb);

    // ---- External-control surface (Bitfocus Companion, custom remotes) ----
    // Compact machine-readable transport summary: project header facts, every
    // on-air item (name, colour, index path, elapsed/remaining), the effective
    // "Up Next" target, selection + Show Mode, master gain/limiter state and
    // QuickPlay slot bindings. Built for polling-free control surfaces — fetch once
    // on connect, then keep it fresh from the /ws push messages (cue_state,
    // meters, doc_patch).
    json state_summary() const;
    // Active playlist card, when a card has been played as a cue. Empty while
    // ordinary cue/assigned-card output owns the picture.
    std::string active_card_uuid() const;
    std::string active_card_origin() const;

    // GO: trigger whatever is armed as "Up Next". Uses the user-set override
    // when present (consumed on success), otherwise derives the target from
    // the currently-playing item's endBehavior — mirroring the client's GO
    // button. Returns the uuid triggered, or empty if nothing was armed /
    // derivable / loaded.
    std::string go(std::optional<std::uint64_t> expected_stop_revision = std::nullopt);

    // Item uuid bound to a QuickPlay slot, or empty if the slot is unbound.
    std::string quick_play_slot_item_uuid(int slot) const;

    // ---- Per-device routing ---------------------------------------------
    // Resolve a unique catalog name or current opened-device id. Opens the
    // selected audio device if needed and creates a
    // dedicated mixer + two master channels routed to it. Returns the
    // mixer id, or empty when unavailable. Without a lifecycle lock, only
    // reuse an existing route.
    audio::MixerChannelId ensure_device_routing(
        const std::string& device_name,
        std::unique_lock<std::recursive_mutex>* lifecycle_lock = nullptr);
    // Release per-project override mixers/master pairs/device references.
    // Owns ProjectState locking; call without mutex_.
    void release_device_routings();

    // Downmix every real audio channel using its decoder channel map, removing
    // any prior item-to-mixer routes for this cue (so the cue plays through
    // exactly one device's mixer).
    void route_cue_to_mixer(const audio::CueId& cue,
                            const audio::MixerChannelId& mixer, bool keep_ltc = false);

    // ---- Preview --------------------------------------------------------
    // Play an item through the configured preview device (project
    // settings.previewDevice). This is independent of the main project
    // playback — the user can preview one cue while another plays through
    // the main outputs (DJ-style pre-listen). At most one preview is
    // active at a time; starting a new one replaces the old. Returns true
    // on success.
    // Capture the committed identity before an unlocked completion can be superseded.
    bool start_preview(const std::string& item_uuid, json* result = nullptr);

    // Card music: plays one song through its normal output (Main faders,
    // meters, limiter) with its level, fades and in/out points, but outside
    // the cue system. It is never a playing cue, never moves Up Next and never
    // runs end behaviours. At most one card-music song plays at a time.
    bool start_card_music(const std::string& item_uuid, const std::string& owner_uuid, std::string* error = nullptr, double volume_db = 0.0);
    /// Card music level (dB, -60..+12) multiplied with the song's group gain.
    bool set_card_music_volume(double volume_db, const std::string& owner_uuid = {});
    void stop_card_music(bool fade = true);
    bool pause_card_music(bool paused);
    bool seek_card_music(double seconds);
    json card_music_state();
    bool stop_preview(json* result = nullptr);
    json preview_state() const;
    // uuid of the currently-previewing item, or empty if no preview active.
    std::string current_preview_item_uuid() const;
    // Engine cue ID for the active preview, or an empty CueId if none.
    audio::CueId current_preview_cue_id() const;

    // Route every LTC-enabled cue's synthetic LTC source channel to the
    // project's configured ltcDevice mixer. Calls without a playback lock
    // use the existing mixer immediately or queue cold routing. Call without
    // holding mutex_.
    void apply_ltc_device_routing(const audio::CueId& only = {},
                                  std::unique_lock<std::recursive_mutex>* playback_lock = nullptr,
                                  std::optional<audio::MixerChannelId> prepared = std::nullopt);

    // Program has one audio path: Main (masters 0/1), opened on the output
    // chosen in Settings (defaultOutputDevice) or, with none chosen, on the
    // system default. Points Main at the current choice and puts every cue
    // without its own output (deviceOverride) on it. Called when the choice
    // changes (including during playback) and when a show has loaded.
    // `prepared` is a device the caller already opened for Main.
    void apply_program_output(std::unique_lock<std::recursive_mutex>& playback_lock,
                              const audio::DeviceId& prepared = {});

    // Stop any active preview and reset preview state so the next call to
    // start_preview() picks up the updated previewDevice setting.
    void apply_preview_device_change(std::unique_lock<std::recursive_mutex>& lifecycle_lock);

    // QuickPlay slot binding (slot → item uuid). Slot < 0 clears.
    bool set_quick_play_slot(int slot, const std::string& item_uuid);
    bool clear_quick_play_slot(int slot);

    // Theme + project settings patches. Each accepts a JSON object that's
    // shallow-merged into the corresponding section.
    bool patch_theme(const json& patch);
    bool patch_settings(const json& patch, std::unique_lock<std::recursive_mutex>* project_lock = nullptr);

    // Atomic card/image replacement only; no transport or output-device edits.
    // The caller holds lock_project_session. A conflict returns no patch.
    std::optional<json> replace_picture(const std::string& destination, const json& before, const json& after);

    // ---- Introspection ---------------------------------------------------
    std::vector<CueMeta> list_cues() const;
    std::optional<CueMeta> find_cue(const audio::CueId& id) const;

    std::vector<MixerChannelMeta> list_mixer_channels() const;

    std::filesystem::path media_root() const;
    void set_media_root(std::filesystem::path p);

    audio::AudioEngine& engine() noexcept { return engine_; }

    // Snapshot of current playback state for crash-resume purposes.
    struct PlaybackSnapshot {
        std::string project_file;   // empty if no project is open
        std::string item_uuid;      // empty if nothing is playing
        double      position_sec = 0.0;
    };
    // Thread-safe; safe to call from the heartbeat loop every 200 ms.
    PlaybackSnapshot current_playback_snapshot() const;
    // Snapshot and publish under the reset/close lifecycle lock.
    void publish_crash_resume_state();

    // Audio-load progress accessors — the document JSON arrives instantly,
    // but the engine load can take seconds for big projects. The client
    // shows a progress bar based on these.
    bool         audio_loading() const noexcept { return loading_audio_.load(); }
    std::size_t  audio_loaded_count() const noexcept { return load_progress_loaded_.load(); }
    std::size_t  audio_total_count()  const noexcept { return load_progress_total_.load(); }
    // Structured show-readiness result. Failed entries identify media that
    // could not be resolved or opened; `ready` becomes true only after the
    // current mirror finishes with no such entries.
    json audio_readiness() const;

private:
    audio::AudioEngine&        engine_;
    mutable std::mutex         mutex_;
    std::mutex                 mirror_mutex_;
    // Incremented whenever the complete project document is replaced. Async
    // decoder publication must match the generation it snapshotted.
    std::uint64_t              document_generation_ = 0;
    std::uint64_t              project_open_revision_ = 0; // Save As keeps the same show.
    std::string                project_session_id_;

    std::unordered_map<std::string, CueMeta>          cues_;
    std::unordered_map<std::string, MixerChannelMeta> mixers_;
    std::vector<RouteSendV2>       item_routes_;
    std::vector<MixerToMasterV2>   mixer_routes_;
    std::vector<MasterAssignment>  master_assignments_;

    std::filesystem::path media_root_ = std::filesystem::current_path() / "media";
    std::string           project_name_ = "Untitled";
    std::filesystem::path project_file_path_;

    // The full client-side project document (items, QuickPlays, theme, etc.). The
    // server treats most of this as opaque user data — only audio items have
    // engine-facing meaning, and they are mirrored into `cues_`. We keep the
    // whole document here so a remote client can fetch it back via GET.
    json document_;

    // Repairs to the current show remain visible until a successful save.
    RepairInfo pending_repair_info_;

    // Fingerprint of the show's content as last opened or written to disk
    // (guarded by mutex_). The header reports edits made since, so a window
    // that reloads after a crash still knows the show has unsaved changes.
    std::size_t saved_content_fingerprint_ = 0;
    void mark_content_saved_locked() { saved_content_fingerprint_ = content_fingerprint(document_); }
    static void strip_non_content(json& document);
    static std::size_t content_fingerprint(const json& document);

    // uuid → engine cue id, for audio items currently loaded.
    std::unordered_map<std::string, audio::CueId> item_uuid_to_cue_;
    std::unordered_map<std::string, float> group_gains_;
    // Runtime-only diagnostic cue id -> uploaded temp file. An empty path
    // identifies a server-local file that this state does not own.
    std::unordered_map<std::string, std::filesystem::path> diagnostic_cues_;

    // Pending "Up Next" override set by the user mid-playback. Consumed and
    // cleared when the currently-playing item's end-behavior fires "next".
    // Guarded by mutex_.
    std::string next_item_override_;
    // True when next_item_override_ was set by the operator rather than derived
    // by the server. See set_next_item_override(). Guarded by mutex_.
    bool next_item_override_manual_{false};
    bool next_item_for_go_only_{false};

    // Shared operator UI state (see the Show-control surface above). All
    // guarded by mutex_.
    std::string selected_item_uuid_;
    bool        show_mode_ = false;
    std::string ui_locale_ = "en";

    // Trigger ordering: every play_item() stamps the item with the next value
    // of trigger_seq_counter_, so control surfaces can tell which of several
    // on-air items was fired LAST (what an operator means by "currently
    // playing") rather than which sits highest in the playlist. Guarded by
    // mutex_; entries are dropped when the project resets.
    std::unordered_map<std::string, long long> item_trigger_seq_;
    long long                                  trigger_seq_counter_ = 0;

    // Background "audio mirror is still in progress" state. Exposed to
    // clients via /api/project so the UI can show a progress bar without
    // blocking on the mirror finishing.
    std::atomic<bool>        loading_audio_{false};
    std::atomic<std::size_t> load_progress_loaded_{0};
    std::atomic<std::size_t> load_progress_total_{0};
    std::thread              load_thread_;
    std::atomic<bool>        mirror_cancel_{false};
    struct AudioLoadFailure {
        std::string code;
        std::string path;
    };
    // Guarded by mutex_. Kept outside document_ so transient machine/path
    // failures are never persisted into the user's project file.
    std::unordered_map<std::string, AudioLoadFailure> audio_load_failures_;
    json audio_readiness_locked() const;

    // Per-device routing infrastructure: each unique output device name
    // referenced by any item's deviceOverride gets its own mixer + a pair
    // of master channels wired to that device. Indexed by device display
    // name. The default device's entry is the "Main" mixer + masters 0/1
    // that the engine sets up automatically.
    struct DeviceRouting {
        audio::DeviceId            device;
        audio::MixerChannelId      mixer;
        audio::MasterChannelIndex  master_l;
        audio::MasterChannelIndex  master_r;
    };
    std::unordered_map<std::string, DeviceRouting> device_routings_;
    // The selection Main was last opened for ("" = system default); empty
    // until Main has a device. Guarded by mutex_.
    std::optional<std::string> main_follows_;
    // Serializes route creation with project-boundary release across mirror,
    // settings, and transport callers. Always acquire before mutex_.
    std::mutex device_routing_mutex_;
    std::uint64_t device_routing_generation_ = 0; // guarded by device_routing_mutex_
    // Next free master channel pair when allocating new device routings.
    // Default device occupies 0/1; preview occupies 30/31; overrides start
    // at 2 and increment by 2.
    audio::MasterChannelIndex next_override_master_ = 2;
    audio::MixerChannelId ensure_device_routing_impl(
        const std::string& routing_key,
        const std::string& device_name,
        std::optional<audio::DeviceId> required_open_device,
        std::unique_lock<std::recursive_mutex>* lifecycle_lock = nullptr,
        const std::function<audio::DeviceId()>& open = {});
    bool reject_output_selection(const std::string& selection,
                                 const std::string& item_uuid = {});
    // Main, on the output Program should play through; opens it when Main is
    // on anything else. Empty when that output cannot be opened, or when
    // `current` turns false while it opens.
    audio::MixerChannelId ensure_program_main(std::unique_lock<std::recursive_mutex>& lifecycle_lock,
                                             const std::function<bool()>& current,
                                             bool route_unassigned = false);
    // Main without opening anything: empty unless Main already plays through
    // the current choice (buffered starts cannot wait for a device).
    audio::MixerChannelId program_main_if_ready();
    // The output Program should play through: the chosen one's name, or empty
    // for the system default.
    std::string program_output_selection() const;
    audio::DeviceId open_program_output(const std::string& selection);
    // Hands `device` (opened for Main) to Main and releases the reference Main
    // held before. Empty, with `device` released, when it cannot be bound.
    audio::MixerChannelId bind_program_main(const audio::DeviceId& device, const std::string& selection,
                                            bool route_unassigned);
    audio::DeviceId open_output_for_edit(
        const std::string& name, std::unique_lock<std::recursive_mutex>& lifecycle_lock,
        std::unique_lock<std::recursive_mutex>* project_lock, const std::function<bool()>& current,
        std::unique_lock<std::mutex>* preparation_lock = nullptr);
    void clear_diagnostic_cues() noexcept;

    // Preview state. The preview infrastructure is opened lazily on first
    // preview request, then re-used (cheaper than reopening the audio
    // device every time the user pre-listens to a new cue).
    audio::CueId           card_music_cue_;           // guarded by mutex_
    std::string            card_music_item_uuid_;
    std::string            card_music_owner_uuid_;
    double                 card_music_volume_linear_ = 1.0;
    std::vector<audio::CueId> card_music_retired_;    // fading out; unloaded once stopped
    void reap_card_music();
    audio::CueId           preview_cue_;
    std::uint64_t          preview_intent_revision_ = 0; // guarded by playback_lifecycle_mutex_
    std::uint64_t          preview_state_revision_ = 0; // guarded by mutex_
    std::string            preview_item_uuid_;
    audio::MixerChannelId  preview_mixer_;
    audio::DeviceId        preview_device_;
    std::string            preview_device_name_;   // last opened, for cleanup on change

    // ---- Sequencer: server-side auto-advance, crossfade, ducking restore ----
    struct DuckedEntry {
        audio::CueId cue_id;
    };
    struct DuckOwner {
        float target_linear = 1.0f;
        double release_seconds = 1.0;
    };
    std::unordered_map<std::string,
        std::unordered_map<detail::PlaybackGenerationFence::Generation, DuckOwner>>
        duck_owners_;
    // A scheduled custom action: at `time_point` seconds (absolute time
    // within the audio file, before in_point trimming), do `action`. Driven
    // by the sequencer alongside crossfade / stop-fade.
    struct ScheduledCustomAction {
        double  time_point  = 0.0;
        json    action;       // copy of the project document's action node
        bool    triggered    = false;
    };
    struct SequencedItem {
        std::string              uuid;
        audio::CueId             cue_id;
        detail::PlaybackGenerationFence::Generation playback_generation = 0;
        double                   crossfade_sec       = 0.0;
        double                   stop_fade_sec       = 0.0;
        double                   effective_end       = 0.0;
        std::uint64_t            end_frame           = 0;
        bool                     crossfade_triggered = false;
        bool                     stop_fade_triggered = false;
        // "Start Next" segue marker: when the playhead crosses
        // start_next_time (absolute seconds within the file, same convention
        // as ScheduledCustomAction::time_point), the next item starts at its
        // own volume/fades while this cue keeps playing. 0 = disabled.
        // start_next_fade_sec > 0 additionally begins this cue's fade-out at
        // the marker. Once triggered, the item's own end-behaviour advance is
        // suppressed (the playlist already moved on).
        double                   start_next_time      = 0.0;
        double                   start_next_fade_sec  = 0.0;
        bool                     start_next_triggered = false;
        // End-behaviour snapshot decides whether to prepare an exact audio
        // handoff for a zero-crossfade follow. Preparation stays silent.
        std::string              end_action;            // next / goto-item / goto-index / loop / nothing
        std::string              goto_target_uuid;      // goto-item target
        std::vector<int>         goto_target_index;     // goto-index path
        bool                     advance_triggered    = false;
        std::shared_ptr<audio::PreparedFollow> prepared_follow;
        std::string              prepared_target_uuid;
        std::string              music_warm_target;
        std::string              music_warm_backup;
        // Runtime-only Cue to Continue state. The resolved target is captured
        // when the operator arms the current pass; it is never serialized.
        bool                     continue_armed       = false;
        bool                     continue_to_play_next = false;
        std::string              continue_target_uuid;
        // Arming or cancelling clears the timing-based follows; toggling back
        // restores what the pass had before the operator touched it.
        double                   follow_saved_crossfade_sec       = 0.0;
        double                   follow_saved_start_next_time     = 0.0;
        double                   follow_saved_start_next_fade_sec = 0.0;
        // QuickPlay pass. Its follow always starts at the natural
        // end on the control thread, like an armed Cue to Continue.
        bool                     quick_play           = false;
        // The operator cancelled this pass's authored follow. Runtime-only.
        bool                     follow_suppressed    = false;
        std::vector<DuckedEntry> ducked;
        double                   duck_release_sec = 1.0;
        std::vector<ScheduledCustomAction> custom_actions;
    };
    struct GroupRun {
        std::string group_uuid;
        std::vector<std::string> descendants;
        std::string end_action;
        std::string target_uuid;
        std::vector<int> target_index;
        std::uint64_t generation = 0;
    };
    std::vector<GroupRun> group_runs_;
    std::uint64_t next_group_generation_ = 0;
    std::vector<SequencedItem> sequenced_items_;
    // A cue crossfading out still plays the end of its file: the custom
    // actions timed there run as it passes them. Its playback generation stays
    // current until it ends, so a stop, replay or new show cancels it.
    struct CrossfadeTail {
        std::string  uuid;
        audio::CueId cue_id;
        detail::PlaybackGenerationFence::Generation playback_generation = 0;
        double       effective_end = 0.0;
        std::vector<ScheduledCustomAction> custom_actions;
    };
    std::vector<CrossfadeTail> crossfade_tails_;   // guarded by sequencer_mutex_
    // Items whose start is under way (it may be reading media or opening an
    // output with the lifecycle lock released), with the playback intent it
    // began under. A second press for one still current leaves that start
    // alone instead of superseding it.
    mutable std::mutex starting_items_mutex_;
    std::unordered_map<std::string, std::uint64_t> starting_items_;
    // Caller holds playback_lifecycle_mutex_.
    bool item_starting(const std::string& uuid) const;
    class StartingMark {
    public:
        StartingMark(ProjectState& state, const std::string& uuid, std::uint64_t intent, bool active);
        ~StartingMark();
        StartingMark(const StartingMark&) = delete;
        StartingMark& operator=(const StartingMark&) = delete;
    private:
        ProjectState& state_;
        std::string   uuid_;
        bool          owned_ = false;
    };
    std::mutex                 sequencer_mutex_;
    // Serializes control-plane playback lifetime changes with unlocked
    // sequencer dispatch. Recursive because a follow action can trigger play.
    // Serializes project lifetime boundaries while allowing transport controls
    // (especially Stop All) to acquire playback_lifecycle_mutex_ during waits.
    std::recursive_mutex         project_operation_mutex_;
    std::recursive_mutex         playback_lifecycle_mutex_;
    // Serializes edits and show switches. GO uses only the target's source ownership.
    std::mutex                  playback_preparation_mutex_;
    // Audition storage must not delay preparation of the next Program cue.
    std::mutex                  preview_preparation_mutex_;
    std::uint64_t                playback_intent_revision_ = 0;
    std::uint64_t                settings_intent_revision_ = 0;
    // HTTP Stop All can overtake cue starts still waiting in a WebSocket.
    std::atomic<std::uint64_t>    stop_revision_{0};
    // Serializes snapshot through atomic replace. mutex_ remains brief and is
    // never held during filesystem I/O.
    mutable std::mutex           save_mutex_;
    // Automatic backups; all guarded by save_mutex_. The baseline identifies
    // the open (revision + file) whose on-disk "as opened" copy is already
    // safe, so only the first save after an open bypasses the interval.
    bool                         backup_baseline_known_ = false;
    std::uint64_t                backup_baseline_revision_ = 0;
    std::filesystem::path        backup_baseline_path_;
    std::optional<std::chrono::steady_clock::time_point> last_show_backup_at_;
    std::string                  last_show_backup_failure_;
    std::optional<std::chrono::steady_clock::time_point> last_show_backup_failure_at_;
    // Called by save() just before the atomic replace, with save_mutex_ held
    // and no project lock held. Never throws.
    void backup_show_file_before_overwrite(const std::filesystem::path& path,
                                           std::uint64_t open_revision) noexcept;
    detail::PlaybackGenerationFence playback_generations_;
    std::thread                sequencer_thread_;
    std::atomic<bool>          sequencer_running_{false};

    void start_sequencer();
    void stop_sequencer();
    void sequencer_loop();
    void handle_item_ended(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const SequencedItem& item);
    void execute_custom_action(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const json& action);
    void cancel_prepared_follows(const std::string& changed_uuid = {});
    enum class ItemPlayPhase { Immediate, Validate, Prepare, AlreadyStarted, Recovery, Buffered, PrepareBuffered };
    bool play_card_item(const std::string& uuid, bool quick_play = false);
    bool stop_card_item(const std::string& uuid, const std::string& replacement_uuid = "");
    bool handle_linked_media_finished(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const std::string& uuid);
    bool active_link_contains(const std::string& uuid);
    std::string active_card_uuid_;
    std::string active_card_origin_ = "playlist";
    std::string active_linked_media_uuid_;
    bool play_item_impl(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const std::string& uuid,
                        double fade_in_override_sec,
                        const audio::CueId& exclude_from_ducking,
                        double start_position_override_sec,
                        ItemPlayPhase phase);

    // Resolve the uuid the given item should auto-advance to, for its
    // endBehavior (next / goto-item / goto-index only; empty for loop /
    // nothing / no target). An armed "Up Next" override takes precedence and
    // is consumed only by a successful trigger. Takes its own locks.
    std::string resolve_advance_target(const std::string& source_uuid, bool manual_override_only = false);
    // A QuickPlay lives outside the playlist, so its authored ending cannot use
    // the playlist's sibling order: Play Next means the cue GO would start, and
    // Go to Item/Index means that authored target, whatever is armed Up Next.
    // nullopt when source_uuid is not a QuickPlay. Takes its own locks.
    std::optional<std::string> quick_play_advance_target(const std::string& source_uuid);
    void broadcast_cue_follow(const std::string& uuid, const char* follow);
    std::string music_backup_for(const std::string& source_uuid);
    bool start_music_backup(std::unique_lock<std::recursive_mutex>& lifecycle_lock,
                            const std::string& source_uuid, const std::string& missed_target);
    void apply_duck_owner(detail::PlaybackGenerationFence::Generation owner,
                          const audio::CueId& target, float target_linear,
                          double attack_seconds, double release_seconds);
    void release_duck_owners(const SequencedItem& item);
    void cancel_group_runs_for_item(
        const std::string& uuid,
        const std::vector<std::uint64_t>& preserved_generations = {});
    std::vector<std::uint64_t> prepare_group_sequence_transition(
        const std::string& source_uuid, const std::string& target_uuid, bool commit = true);
    bool trigger_sequence_item(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const std::string& source_uuid,
                               const std::string& target_uuid,
                               double fade_in_override_sec = -1.0,
                               const audio::CueId& exclude_from_ducking = audio::CueId{},
                               bool already_started = false, bool buffered = false);
    void complete_group_runs_for_item(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const std::string& uuid);
    bool trigger_item_impl(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const std::string& uuid,
                           double fade_in_override_sec,
                           const audio::CueId& exclude_from_ducking,
                           bool consume_armed_override,
                           const std::vector<std::uint64_t>& preserved_generations,
                           bool already_started = false, bool buffered = false);

    // Resolve Cue to Continue's target without consulting endBehavior.action:
    // targetUuid, then targetIndex, then the next sibling. Caller holds mutex_.
    std::string resolve_loop_continuation_target_locked(
        const std::string& current_uuid) const;

    // Server-authoritative "Up Next" arming for cues with no end behaviour
    // (endBehavior.action == "nothing") when settings.autoCueNextWithoutEnd-
    // Behavior is enabled. Advances the arming to the next document item; at
    // the end of the list a natural end wraps to the first item while a manual
    // stop leaves the arming untouched. Broadcasts via next_item_set doc_patch.
    // Owns all locking — call with no lock held.
    void arm_next_after_stop(const std::string& stopped_uuid, bool was_manual);

    // Arm the very first playable item when a project opens and nothing is
    // armed or playing, so the operator's first GO fires without a click.
    // Gated on settings.autoCueNextWithoutEndBehavior. Call with no lock held.
    void arm_first_item_on_open();
    // Tells clients Up Next is empty, if it is, after a show closes or opens.
    void announce_cleared_next_item();

    // True when the item's cue is currently on air (Playing, FadingIn or
    // Paused). The automatic advance paths (Start Next, crossfade,
    // end-behaviour "next") use this to avoid restarting a next item the
    // operator already started manually. Groups have no cue → false.
    bool item_on_air(const std::string& uuid);
    // True while any Program cue, or the preview when `include_preview`, is
    // not fully stopped (playing, fading or paused).
    bool playback_active(bool include_preview = true);

public:
    // The control server queues HTTP custom actions on its single bounded
    // worker; renderers receive results without executing side effects.
    void set_external_action_handler(std::function<void(const json&)> handler);

    // Install a callback invoked whenever the "Up Next" override changes for
    // ANY reason (client request or server-side arming). The control server
    // installs this to fan the change out to every client as a next_item_set
    // doc_patch, so server-initiated arming (#28 auto-cue, first-item, wrap) is
    // mirrored by all clients instead of being decided per-client. Called with
    // no ProjectState lock held.
    void set_next_item_broadcaster(std::function<void(const std::string&)> cb);

private:
    std::function<void(const json&)> external_action_handler_;
    std::function<void(const std::string&)> next_item_broadcaster_;
    std::function<void(const json&)> ui_state_broadcaster_;

    // Backward-compat translator: takes a legacy 1.x project document and
    // produces a v2-flavoured one with the equivalent routing matrix.
    json upgrade_legacy_document(const json& legacy) const;
    bool is_legacy_document(const json& doc) const;
    // The schemas load() accepts from a .dwcue file.
    bool is_supported_show_document(const json& doc) const;


    // Build an initial empty document with default theme + empty sections.
    static json default_empty_document();

    // Stop/remove orphaned item mappings under mutex_; caller unloads returned
    // cues after releasing document/lifecycle ownership.
    std::vector<audio::CueId> retire_missing_item_cues_locked();

    // Decode/publish a whole project's audio on the existing background loader.
    void start_async_mirror();

    // ---- Single-item async audio load (#43) --------------------------------
    // add_item() / update_item() used to run mirror_items_to_engine_locked()
    // while holding mutex_, so the synchronous audio decode of ONE new file
    // blocked every other request (play_item, stop, state, WS/HTTP handlers)
    // for its full duration. Instead they now reserve the CueId under the lock,
    // register a placeholder CueMeta, and hand the decode to a background
    // loader thread which publishes the finished cue afterwards.

    // Reserve a cue id for `uuid`, register the placeholder CueMeta, and queue
    // the decode. Caller MUST hold mutex_. Returns the reserved id (never empty
    // unless `path` is empty). `item` is the document node, used for the
    // placeholder's display name / duration and re-read when the load lands.
    audio::CueId begin_item_load_locked(const std::string& uuid,
                                        detail::MediaPaths paths,
                                        const json& item, bool media_changed = false);

    // Loader thread body: decode queued items and publish them.
    void loader_loop();
    void queue_loaded_routing(std::uint64_t generation, bool apply_program, bool apply_main = true);
    void loaded_routing_loop();
    void prepare_music_backups();
    void prepare_music_target(const std::string& uuid);
    using MediaRevisionCandidates = std::vector<std::pair<std::string, std::weak_ptr<audio::PlaybackItem>>>;
    void publish_media_revisions(std::uint64_t generation, const MediaRevisionCandidates& changed);
    void stop_loaders();

    // Apply one document item's engine-visible properties (gain, fades,
    // out point, LTC) to its PlaybackItem during loader publication.
    // Caller must hold mutex_.
    void apply_item_properties_locked(const json& item, const std::shared_ptr<audio::PlaybackItem>& cue);
    float group_gain_locked(const std::string& uuid) const;
    void cache_group_gains_locked(const json& items, float parent_gain);
    void refresh_group_gains_locked();

    // Playback commands only inspect the pending set and published engine cue;
    // decoder completion is never awaited by a transport request.
    bool item_ready_to_play(const std::string& uuid) const;

    struct LoadRequest {
        std::string           uuid;
        audio::CueId          cue_id;
        detail::MediaPaths    paths;
        bool                  media_changed = false;
        json                  properties;
        bool                  prime = false;
    };
    std::deque<LoadRequest>         load_queue_;
    std::unordered_map<std::string, audio::CueId> pending_load_uuids_;
    mutable std::mutex              loader_mutex_;      // guards both of the above
    std::condition_variable         loader_cv_;         // work available
    std::thread                     loader_thread_;
    bool                            loaders_stop_ = false;
    struct LoadedRoutingRequest {
        std::uint64_t generation;
        std::uint64_t stop;
        bool apply_program;
        bool apply_main;
    };
    std::optional<LoadedRoutingRequest> loaded_routing_; // guarded by loader_mutex_
    std::condition_variable            loaded_routing_cv_;
    std::thread                        loaded_routing_thread_;

    // Walk the items tree calling `visit(item_json, parent_uuid)` for each.
    static void for_each_item(json& doc,
                              const std::function<void(json& /*item*/,
                                                       const std::string& /*parent_uuid*/)>& visit);
    static std::unordered_map<std::string, detail::MediaPaths> media_paths_by_uuid(json& doc);

    // Return the uuid of the item that should play *after* `current_uuid`,
    // based on its endBehavior. Empty string if there isn't a deterministic
    // next item (e.g. "nothing"). Manual GO also honors the Nothing setting
    // and loop replay; automatic follow/pre-warming retain their old behavior.
    // Caller must hold mutex_.
    std::string resolve_next_item_locked(const std::string& current_uuid,
                                         bool manual_go = false) const;

    // Resolve an index *path* (array of child indices, as produced by the
    // client's endBehavior.targetIndex / findItemByIndex) to the uuid of the
    // item it points at. Descends into group `children` at each level. Empty
    // string if the path is out of range. Caller must hold mutex_.
    std::string resolve_index_path_locked(const std::vector<int>& path) const;

    // Uuid of the first audio item in document order (depth-first through
    // groups), or empty if the playlist has no audio items. Caller must hold
    // mutex_. Used by the server-side "Up Next" arming.
    std::string first_playable_item_uuid_locked(const json* scope = nullptr) const;
    std::string play_next_playlist_target(const std::string& source_uuid);
    json* playlist_siblings_locked(const std::string& parent_uuid);

    // Every playlist item uuid in the client's flat selection order: each node
    // followed by its children, depth-first. Groups are included (they are
    // selectable and triggerable). Caller must hold mutex_.
    std::vector<std::string> flat_item_uuids_locked() const;

    // Re-apply the in-memory state to the AudioEngine (post-load or reset).
    void apply_to_engine_locked();

    // Point media_root_ at the current project's "media" subfolder, derived
    // from document_["folderPath"]. This keeps every uploaded / copied media
    // file inside the project folder so the project stays fully portable, and
    // guarantees the server never reads or writes media outside that folder.
    // No-op when folderPath is empty (unsaved project). Caller must hold mutex_.
    void update_media_root_from_folder_locked();
};

} // namespace liveplay::core
