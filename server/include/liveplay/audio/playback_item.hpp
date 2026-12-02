// ============================================================================
// liveplay/audio/playback_item.hpp
// ----------------------------------------------------------------------------
// A single live cue instance — Tier 1 of the mixer tree.
//
// Each PlaybackItem owns:
//   * Its own ma_decoder (independent state per cue, even when two cues load
//     the same file — solves the DonWells Cue 1.x state-sharing bug)
//   * Per-item linear gain + fade envelope (in/out)
//   * Transport state (Stopped / Playing / FadingOut / Paused)
//   * An optional LTCGenerator that occupies a synthetic source channel
//     appended after the file's real channels
//   * A per-source-channel Meter
//
// Public mutators are control-thread safe (atomics + mutex for the decoder).
// render_block() is audio-thread-only.
//
// Manual-stop fade contract:
//   stop()        → if the configured fade-out duration is non-zero, transition
//                   into FadingOut for that duration, then Stopped.
//   stop_now()    → immediate stop, ignoring fade duration (panic button).
//   master_stop() → goes through stop() (so fades are honoured).
//   natural end-of-file → also funnels through stop() with the fade.
//   ⇒ all three paths converge on the same envelope code → guaranteed
//     consistent behaviour, fixing the 1.x "fade only on natural end" gap.
// ============================================================================
#pragma once

#include "liveplay/audio/ltc_generator.hpp"
#include "liveplay/audio/meter.hpp"
#include "liveplay/audio/types.hpp"

#include <atomic>
#include <array>
#include <chrono>
#include <filesystem>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

// Forward-declare to keep miniaudio.h out of this public header.
struct ma_decoder;

namespace liveplay::audio {

enum class TransportState : std::uint8_t {
    Stopped     = 0,
    Playing     = 1,
    FadingIn    = 2,
    FadingOut   = 3,
    Paused      = 4,
};

struct PlaybackItemDesc {
    CueId                    id;
    std::filesystem::path    file_path;
    SampleRate               mix_sample_rate = kDefaultMixSampleRate;
    FrameCount               render_block    = kDefaultRenderBlock;

    // Default channel count emitted by the decoder when the file doesn't
    // declare one we recognise. 2 (stereo) covers ~all real-world cues.
    ChannelCount             fallback_channels = 2;

    // Per-cue fade durations (0 ms = instant).
    std::chrono::milliseconds fade_in_duration  {0};
    std::chrono::milliseconds fade_out_duration {0};

    // LTC: nullopt = no LTC on this cue. When set, the LTCGenerator's mono
    // output is appended as an extra source channel after the file's
    // channels — index = file_channels (0-based).
    bool                      ltc_enabled = false;
    LTCFrameRate              ltc_frame_rate = LTCFrameRate::Fps30;
    std::chrono::nanoseconds  ltc_offset    {0};
};

// Statistics that the control thread can read for UI / debugging.
struct PlaybackItemStats {
    TransportState  transport      = TransportState::Stopped;
    FrameCount      playhead_frame = 0;
    double          playhead_seconds = 0.0;
    ChannelCount    source_channels = 0;     // including LTC if enabled
    bool            file_loaded     = false;
    bool            at_end          = false;
    bool            decode_error    = false;
    int             decoder_result  = 0;     // native decoder result; 0 = none
    std::uint64_t   read_ahead_underruns = 0;
    std::uint32_t   read_ahead_blocks    = 0;
};

class PlaybackItem {
    friend class AudioEngine;
public:
    explicit PlaybackItem(PlaybackItemDesc desc);
    ~PlaybackItem();

    PlaybackItem(const PlaybackItem&) = delete;
    PlaybackItem& operator=(const PlaybackItem&) = delete;

    // Open the decoder. Returns false on failure (file missing, format
    // unsupported, etc.). Idempotent — calling twice is allowed but rebuilds
    // the decoder.
    bool load();
    bool refresh_source_revision(); // Filesystem check; background/control threads only.
    bool source_changed() const noexcept { return source_changed_.load(std::memory_order_acquire); }
    void invalidate_source() noexcept {
        if (!source_changed_.exchange(true, std::memory_order_acq_rel))
            playback_revision_.fetch_add(1, std::memory_order_acq_rel);
    }
    std::string source_revision() const;
    std::uint64_t duration_frames() const noexcept { return duration_frames_.load(std::memory_order_acquire); }
    // The out point that ends the cue before its file does, or 0. One at, past
    // or within a block of the file's end is the file's end: there is no tail
    // audio after it to fade. (Imports set the out point to the file length;
    // treating that as a soft out point faded a second of silence after the
    // last audio and held the next cue back by the fade-out time.)
    std::uint64_t soft_out_point_frames() const noexcept {
        const auto out = out_point_frames_.load(std::memory_order_acquire), total = duration_frames();
        return out > 0 && (total == 0 || out + desc_.render_block < total) ? out : 0;
    }
    std::uint64_t end_frame() const noexcept {
        const auto out = soft_out_point_frames();
        return out > 0 ? out : duration_frames();
    }

    // Close the decoder and free its memory. Stops playback first.
    void unload();

    // ---- Transport (control thread) --------------------------------------
    void play();
    void stop();                                  // honours fade_out_duration
    void stop_now();                              // hard stop, ignores fade
    void pause();
    void resume();
    void seek_seconds(double seconds);

    // ---- Mutators --------------------------------------------------------
    void set_gain_db(float db) noexcept;
    void set_group_gain_linear(float linear) noexcept;
    // Absolute Duck Level ceiling, independent of the saved fader. Set active
    // false to release it; an active level of 1 still caps boosts at 0 dB.
    void set_duck_gain_linear(float linear,
                              std::chrono::milliseconds duration,
                              bool active = true) noexcept;
    // Fade durations are mirrored into atomics so the audio thread can read the
    // fade-out length without racing these control-thread writes (desc_ keeps a
    // copy for serialization and control-thread reads).
    void set_fade_in (std::chrono::milliseconds d) noexcept {
        desc_.fade_in_duration  = d;
        fade_in_ms_.store(d.count(), std::memory_order_release);
    }
    void set_fade_out(std::chrono::milliseconds d) noexcept {
        desc_.fade_out_duration = d;
        fade_out_ms_.store(d.count(), std::memory_order_release);
    }
    void set_ltc_enabled(bool enabled);
    void set_ltc_frame_rate(LTCFrameRate fr);
    void set_ltc_offset(std::chrono::nanoseconds offset) noexcept;

    // Retune source-meter ballistics (applies to existing meters immediately
    // and to any meters created later, e.g. after an LTC channel-count
    // change). Safe mid-playback.
    void set_meter_ballistics(const MeterBallistics& b) noexcept;

    // Toggle 4× oversampled true-peak detection on the source meters (same
    // apply-now-and-to-future-meters semantics as set_meter_ballistics).
    void set_true_peak_metering(bool enabled) noexcept;

    // Toggle K-weighted loudness on the source meters (same semantics).
    void set_loudness_metering(bool enabled) noexcept;

    // Configure a soft end-of-playback point in seconds (the item's "out
    // point"). When the playhead reaches this frame, the same code path as
    // natural EOF runs — stop() honours fade_out_duration. Pass <= 0 to
    // disable (play to natural EOF). Safe to set while playing.
    void set_out_point_seconds(double seconds) noexcept;

    // Enable/disable seamless looping. When enabled, reaching EOF / out-point
    // seeks the decoder back to `in_seconds` and continues playing without
    // transitioning to FadingOut/Stopped — so the broadcast loop never emits a
    // transient "Stopped" cue_state edge mid-loop and the client UI keeps the
    // cue visible the whole time. Safe to call while playing.
    void set_loop(bool enabled, double in_seconds = 0.0) noexcept;

    // Returns true (and clears the flag) if this item finished playing
    // naturally (reached EOF or out-point, including any configured
    // fade-out). Returns false if the item was explicitly stopped or
    // hasn't stopped yet. Called by the ProjectState sequencer thread.
    bool take_natural_end() noexcept;

    // Current target gain in dB. Used by the sequencer to snapshot a
    // cue's gain before ducking so it can be restored afterward.
    float gain_db() const noexcept;

    // Fade out over `dur` and stop, without modifying the stored
    // fade_out_duration. Used by the crossfade and stop-fade sequencer
    // so these fades don't disturb the "explicit-stop" fade setting.
    void stop_with_fade(std::chrono::milliseconds dur);

    // For a stopped cue, position the decoder at `start_seconds` and
    // synchronously fill the bounded read-ahead queue. Active cues are left
    // unchanged. `seconds` caps how much is filled; the queue itself is
    // deliberately much smaller than two seconds. Returns false when the
    // decoder isn't ready.
    bool prime(double seconds = 2.0, double start_seconds = 0.0) noexcept;
    bool has_buffered_start(double start_seconds) noexcept;

    // Prepared follows keep decoding/control work off the audio callback.
    // Zero means preparation failed; changes to playback intent invalidate it.
    std::uint64_t prepare_start();
    std::uint64_t playback_revision() const noexcept {
        return playback_revision_.load(std::memory_order_acquire);
    }
    bool prepared_start_ready(std::uint64_t expected) const noexcept;
    bool start_prepared_rt(std::uint64_t expected) noexcept;
    bool finish_follow_rt(std::uint64_t expected) noexcept;

    // Decode-worker entry point. Fills at most `max_blocks` free read-ahead
    // slots and returns true when it produced anything. AudioEngine calls this
    // from fixed shared workers without waiting behind another decoder operation.
    bool service_read_ahead(std::size_t max_blocks = 1, bool wait_for_decoder = true) noexcept;

    // ---- Introspection ---------------------------------------------------
    const CueId&     id() const noexcept                  { return desc_.id; }
    const PlaybackItemDesc& desc() const noexcept         { return desc_; }
    ChannelCount     source_channel_count() const noexcept;  // includes LTC if enabled
    ChannelCount file_channel_count() const noexcept { return file_channels_.load(std::memory_order_acquire); }
    bool ltc_enabled() const noexcept { return ltc_enabled_atomic_.load(std::memory_order_acquire); }
    LTCFrameRate ltc_frame_rate() const noexcept { return ltc_frame_rate_atomic_.load(std::memory_order_acquire); }
    std::chrono::nanoseconds ltc_offset() const noexcept { return std::chrono::nanoseconds{ltc_offset_ns_.load(std::memory_order_acquire)}; }
    // Serialize complete control preparations; Stop/render never acquire this mutex.
    std::mutex& preparation_mutex() noexcept { return preparation_mutex_; }
    // Control thread: cached native-map sends; never waits for decoder I/O.
    std::array<float, 2> stereo_mix_gains(ChannelIndex channel) const;
    PlaybackItemStats stats() const noexcept;

    // True if the decoder returned an unexpected error mid-playback (i.e. not a
    // clean end-of-file) since the flag was last cleared — e.g. a file dropping
    // off a flaky network/USB drive. The error is sticky for reconnect snapshots;
    // take_decode_error() separately consumes the one-shot notification used by
    // the sequencer/control layer.
    bool had_decode_error() const noexcept {
        return decode_error_.load(std::memory_order_acquire);
    }
    bool failed_read_pending() const noexcept {
        if (!had_decode_error()) return false;
        std::unique_lock lock{decoder_mutex_, std::try_to_lock};
        return !lock.owns_lock();
    }
    int decoder_error_code() const noexcept {
        return decode_error_code_.load(std::memory_order_acquire);
    }
    int take_decode_error() noexcept {
        if (!decode_error_pending_.exchange(false, std::memory_order_acq_rel)) return 0;
        return decode_error_code_.load(std::memory_order_acquire);
    }
    void clear_decode_error() noexcept {
        decode_error_pending_.store(false, std::memory_order_release);
        decode_error_code_.store(0, std::memory_order_release);
        decode_error_.store(false, std::memory_order_release);
    }

    MeterSnapshot source_meter(ChannelIndex ch) const noexcept;
    // Consuming read (resets the channel's max-since-read). Broadcaster only.
    MeterSnapshot source_meter_consume(ChannelIndex ch) noexcept;

    // ---- Audio thread ----------------------------------------------------
    // Render `frame_count` frames into `out` (deinterleaved per source channel).
    // `out` must point at an array of `source_channel_count()` channel pointers,
    // each at least `frame_count` Samples long. The engine pre-allocates these
    // buffers and reuses them.
    //
    // Returns the number of frames actually written. May be less than
    // frame_count when end-of-file is reached this block; the rest is silenced
    // and the transport transitions to Stopped (via the fade pathway).
    // Render thread, while no output is running (so nothing renders): finish
    // an explicit stop at once instead of leaving its fade where it is.
    void settle_stop_without_output() noexcept;
    std::size_t render_block(Sample* const* out_channel_buffers,
                             ChannelCount   out_channel_count,
                             std::size_t    frame_count) noexcept;

#ifndef LIVEPLAY_TEST_ACCESS
private:
#endif
    PlaybackItemDesc desc_;
    std::mutex preparation_mutex_;

    // Owned decoder. Pointer because miniaudio types stay out of this header.
    // Only control operations and AudioEngine's shared decode workers touch it;
    // render_block() consumes predecoded blocks and never locks or reads files.
    std::unique_ptr<ma_decoder> decoder_;
    mutable std::mutex          decoder_mutex_;
    std::atomic<bool>           decoder_ready_{false};
    std::atomic<bool>           source_changed_{false};
    std::shared_ptr<const std::string> loaded_source_revision_;
    using StereoGains = std::vector<std::array<float, 2>>;
    std::shared_ptr<const StereoGains> stereo_gains_;
    std::atomic<ChannelCount>   file_channels_{0};

    // Fixed-capacity read-ahead allocated in load(). decoder_mutex_ serializes
    // worker/control producers; the sole consumer is render_block().
    // Decoded audio kept ahead of each playing cue: 48 blocks, about a
    // quarter second at 48 kHz, so a slow disk, network share or a busy
    // machine can stall the decoder that long without a gap. GO decodes only
    // the first kPrimeBlockCount itself; the decode worker fills the rest.
    static constexpr std::size_t kReadAheadBlockCount = 48;
    static constexpr std::size_t kPrimeBlockCount = 16;
    struct ReadAheadBlock {
        std::vector<Sample> samples;
        std::uint32_t       frames = 0;
        std::uint64_t       playhead_before = 0;
        std::uint64_t       playhead_after = 0;
        std::uint64_t       loop_end_frame = 0;
        bool                natural_end = false;
        int                 decoder_result = 0;
    };
    std::vector<ReadAheadBlock> read_ahead_;
    std::atomic<std::uint64_t>  read_ahead_read_{0};
    std::atomic<std::uint64_t>  read_ahead_write_{0};
    std::size_t                 read_ahead_offset_ = 0; // render_exclusion_
    std::uint64_t               decode_cursor_frame_ = 0; // decoder_mutex_
    bool                        decode_out_point_passed_ = false; // decoder_mutex_
    std::atomic<bool>           decode_terminal_{false};
    std::atomic<std::uint64_t>  read_ahead_underruns_{0};
    std::uint64_t               starved_frames_ = 0; // render_exclusion_
    bool                        seek_pending_ = false; // render_exclusion_

    // Control operations occasionally replace queue/meter/LTC storage. One
    // lock-free gate gives those operations exclusive access; render_block()
    // only tries once and emits silence rather than ever waiting.
    std::atomic_flag render_exclusion_ = ATOMIC_FLAG_INIT;

    // Transport + gain state (hot atomics).
    std::atomic<TransportState> transport_{TransportState::Stopped};
    std::atomic<std::uint64_t>  playback_revision_{1};
    std::atomic<std::uint64_t>  prepared_revision_{0};
    std::atomic<bool>           rewind_on_play_{false};
    TransportState             paused_transport_ = TransportState::Playing; // render_exclusion_
    // Declick (render_exclusion_): a 10 ms ramp on the output after a pause
    // (down, playing the next audio without consuming it) and a resume (up).
    long long                  declick_remaining_ = 0;
    bool                       declick_rising_ = false;
    std::size_t                pause_peek_frames_ = 0;
    // A playing cue about to jump plays its ramp out, then holds silent until
    // the jump flushes its queue. Tagged with that seek's revision.
    std::uint64_t              seek_hold_revision_ = 0;
    // Set when a playing cue's jump flushes its queue, cleared by its first
    // new audio: the wait for that audio is part of the jump, not a miss.
    bool                       seek_refill_wait_ = false;
#ifdef LIVEPLAY_TEST_ACCESS
    // Runs after a jump releases the decoder, before seek_seconds returns.
    std::function<void()>      after_seek_unlock_for_test_;
#endif
    std::atomic<float>          gain_target_linear_{1.0f};
    std::atomic<float>          gain_current_linear_{1.0f};     // smoothed
    std::atomic<float>          group_gain_target_{1.0f};
    std::atomic<float>          group_gain_current_{1.0f};
    std::atomic<float>          duck_current_linear_{1.0f};
    // Control writers serialize briefly; render takes one revision-validated
    // snapshot and never waits or spins. Target and duration are therefore
    // observed as one coherent command.
    std::atomic_flag            duck_command_write_lock_ = ATOMIC_FLAG_INIT;
    std::atomic<std::uint64_t>  duck_command_revision_{0};
    std::atomic<float>          duck_command_target_linear_{1.0f};
    std::atomic<long long>      duck_command_duration_samples_{0};
    std::atomic<bool>           duck_command_active_{false};
    std::uint64_t               duck_applied_revision_ = 0; // render thread
    float                       duck_target_linear_ = 1.0f; // render thread
    long long                   duck_duration_samples_ = 0; // render thread
    long long                   duck_elapsed_samples_ = 0; // render thread
    bool                        duck_active_ = false; // render thread

    // Per-block fade state (active when transport_ == FadingIn or FadingOut).
    std::atomic<float>          fade_start_linear_{0.0f};
    std::atomic<float>          fade_end_linear_{1.0f};
    std::atomic<long long>      fade_duration_samples_{0};
    std::atomic<long long>      fade_elapsed_samples_{0};

    // Atomic mirrors of desc_.fade_in/out_duration (in ms) for lock-free reads
    // from the audio thread. Written by set_fade_in()/set_fade_out().
    std::atomic<long long>      fade_in_ms_{0};
    std::atomic<long long>      fade_out_ms_{0};

    // Set by render_block() on an unexpected decoder error (see had_decode_error).
    // The sticky state survives event consumption so reconnecting control clients
    // can still report the stopped cue's failure.
    std::atomic<bool>           decode_error_{false};
    std::atomic<int>            decode_error_code_{0};
    std::atomic<bool>           decode_error_pending_{false};

    // Playhead in mix-rate frames. Audio thread is the only writer.
    std::atomic<std::uint64_t>  playhead_frames_{0};
    std::atomic<std::uint64_t>  duration_frames_{0};

    // Out-point: when playhead_frames_ reaches this value, render_block
    // triggers the natural-EOF code path (fade-out then Stopped). 0 disables
    // (play to file end).
    std::atomic<std::uint64_t>  out_point_frames_{0};

    // Seamless-loop state: when loop_enabled_ is true, hitting EOF / out-point
    // inside render_block() seeks the decoder back to loop_in_frames_ and
    // continues playing instead of fading out. Owned by the control thread for
    // writes, read by the audio thread per block.
    std::atomic<bool>           loop_enabled_{false};
    std::atomic<std::uint64_t>  loop_in_frames_{0};

    // Set to true inside render_block() when the natural-end fade-out
    // starts (EOF or out-point triggered). Cleared on explicit stop().
    // When the FadingOut→Stopped transition completes, stopped_naturally_
    // is set and this flag is cleared.
    std::atomic<bool> fading_out_naturally_{false};
    // Set to true when a naturally-initiated fade-out finishes (transport
    // becomes Stopped). Cleared by take_natural_end() or play().
    std::atomic<bool> stopped_naturally_{false};

    // LTC generator (optional). Built fresh whenever LTC config changes.
    std::unique_ptr<LTCGenerator> ltc_;
    std::atomic<bool>             ltc_enabled_atomic_{false};
    std::atomic<LTCFrameRate>     ltc_frame_rate_atomic_{LTCFrameRate::Fps30};
    // Atomic offset so set_ltc_offset() can be called while playing without
    // touching the LTCGenerator from the control thread.
    std::atomic<long long>        ltc_offset_ns_{0};

    // Per-source-channel meters (including LTC if enabled). Sized at load().
    // Telemetry uses its own lifetime lock so a stalled network-file decode
    // cannot block the server's meter broadcaster.
    mutable std::mutex source_meters_mutex_;
    std::vector<std::unique_ptr<Meter>> source_meters_;
    // Current ballistics + feature flags — applied by resize_meters() so
    // meters created after a channel-count change inherit the project
    // settings.
    MeterBallistics meter_ballistics_{};
    bool            meter_true_peak_ = false;
    bool            meter_loudness_  = false;

    // Helpers ----------------------------------------------------------
    void start_fade(float from_lin, float to_lin, std::chrono::milliseconds dur,
                    TransportState during, TransportState after_complete) noexcept;
    void resize_meters(ChannelCount n);
    void begin_render_exclusion() noexcept;
    void end_render_exclusion() noexcept;
    void reset_read_ahead_locked(std::uint64_t frame) noexcept;
    // Declick (render_exclusion_ held): the level the 10 ms ramp has reached,
    // 0..1, and a new ramp that starts from a given level, so a ramp turned
    // round midway never jumps.
    float declick_level_locked() const noexcept;
    void arm_declick_locked(bool rising, float from_level) noexcept;
    // Control side: let a jump's ramp out finish (10 ms, a block at most).
    void wait_for_jump_ramp_out() noexcept;
    bool fill_read_ahead_block_locked() noexcept;
    void stop_for_decode_error(int decoder_result) noexcept;
    void handle_natural_end() noexcept;
};

} // namespace liveplay::audio
