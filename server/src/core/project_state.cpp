// ============================================================================
// project_state.cpp — see project_state.hpp.
// ============================================================================
#include "liveplay/core/project_state.hpp"
#include "liveplay/core/quick_play_migration.hpp"
#include "liveplay/core/project_file.hpp"
#include "liveplay/crash_handler.hpp"
#include "liveplay/logger.hpp"
#include "liveplay/meta/metadata.hpp"
#include "liveplay/util/atomic_file.hpp"
#include "liveplay/util/unicode_path.hpp"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <ctime>
#include <fstream>
#include <functional>
#include <future>
#include <iterator>
#include <limits>
#include <random>
#include <system_error>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <utility>

namespace liveplay::core {

namespace {
inline std::string id_to_string(const audio::CueId& id)          { return id.value; }
inline std::string id_to_string(const audio::MixerChannelId& id) { return id.value; }
inline std::string id_to_string(const audio::DeviceId& id)       { return id.value; }

// Type-safe JSON field read. Unlike nlohmann's .value<T>()/.at().get<T>(),
// this never throws on a wrong-typed (or null) field — it returns `def`
// instead. Malformed project fields (e.g. a number where a string is
// expected) would otherwise throw nlohmann::type_error uncaught through the
// network layer. (#5)
template <class T>
T json_get_or(const nlohmann::json& j, const char* key, const T& def) noexcept {
    try {
        if (auto it = j.find(key); it != j.end() && !it->is_null())
            return it->get<T>();
    } catch (...) {}
    return def;
}

// Convert a Unix timestamp (seconds since epoch) to an ISO 8601 UTC string.
inline std::string unix_ts_to_iso(std::int64_t unix_sec) {
    const std::time_t t = static_cast<std::time_t>(unix_sec);
    std::tm tm_buf{};
#ifdef _WIN32
    gmtime_s(&tm_buf, &t);
#else
    gmtime_r(&t, &tm_buf);
#endif
    char buf[32];
    std::strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%S.000Z", &tm_buf);
    return std::string{buf};
}

// Return the current time as an ISO 8601 UTC string.
inline std::string now_iso() {
    const auto now = std::chrono::system_clock::now();
    return unix_ts_to_iso(
        static_cast<std::int64_t>(
            std::chrono::duration_cast<std::chrono::seconds>(
                now.time_since_epoch()).count()));
}

// Read lastModified from a document, tolerating both ISO string and legacy
// Unix-timestamp integer formats. Returns "" if the field is absent or
// has an unexpected type.
inline std::string read_last_modified(const json& doc) {
    if (!doc.contains("lastModified")) return "";
    const auto& lm = doc["lastModified"];
    if (lm.is_string())          return lm.get<std::string>();
    if (lm.is_number_integer())  return unix_ts_to_iso(lm.get<std::int64_t>());
    if (lm.is_number_unsigned()) return unix_ts_to_iso(
                                     static_cast<std::int64_t>(lm.get<std::uint64_t>()));
    return "";
}

// ---------------------------------------------------------------------------
// Media path resolution
// ---------------------------------------------------------------------------
// An audio item can carry two file references:
//   • mediaPath       — RELATIVE to the project folder, e.g. "media/foo.mp3".
//                       Portable: it stays valid even after the whole project
//                       (the .dwcue file plus its media/ folder) is moved,
//                       because folderPath is rewritten to the file's real
//                       location on load.
//   • mediaServerPath — an ABSOLUTE path captured at import time. Handy while
//                       the project hasn't moved, but goes stale the instant
//                       the project is relocated.
//
// We therefore prefer the relative form whenever it actually points at a file
// on disk, and only fall back to the absolute mediaServerPath when the relative
// form is absent or missing. That makes moved projects — and legacy v1 projects
// (relative mediaPath, but a folderPath baked to the old location) — resolve
// correctly, while still honouring genuine out-of-folder references.
detail::MediaPaths media_paths(const json& item, const std::string& folder) {
    std::string relative;
    if (item.contains("mediaPath") && item["mediaPath"].is_string()) {
        const std::string media_path = item["mediaPath"].get<std::string>();
        if (!media_path.empty()) {
            if (!folder.empty()) {
                relative = folder;
                if (relative.back() != '/' && relative.back() != '\\')
                    relative += '/';
            }
            relative += media_path;
        }
    }
    std::string server;
    if (item.contains("mediaServerPath") && item["mediaServerPath"].is_string())
        server = item["mediaServerPath"].get<std::string>();

    if (relative.empty()) return {util::utf8_to_path(server), {}};
    return {util::utf8_to_path(relative), util::utf8_to_path(server)};
}


// A cue whose media takes longer than this to read on its start is not
// started: the operator's GO has already been reported as unconfirmed.
constexpr auto kLateCueStart = std::chrono::milliseconds{2000};
// How long a GO waits for a fresh device list when its output is not in the
// background-refreshed one.
constexpr auto kFreshDeviceLook = std::chrono::milliseconds{1000};

std::filesystem::path resolve_media_path(const detail::MediaPaths& paths) {
    if (paths.fallback.empty() || paths.preferred == paths.fallback) return paths.preferred;
    std::error_code ec;
    if (!std::filesystem::exists(paths.preferred, ec) && std::filesystem::exists(paths.fallback, ec))
        return paths.fallback;
    return paths.preferred;
}

// Rewrite every audio item to reference its media RELATIVE to the project
// folder whenever the file actually lives inside that folder. The portable
// "media/<file>" mediaPath becomes the canonical reference and the absolute,
// import-time mediaServerPath is dropped, so a saved project never strands its
// media when moved. Genuine out-of-folder references (media that doesn't live
// under the project folder) are left untouched, absolute path and all.
inline void relativize_media_paths(json& doc) {
    const std::string folder = doc.value("folderPath", std::string{});
    if (folder.empty()) return;
    std::error_code ec;
    const auto folder_base =
        std::filesystem::weakly_canonical(util::utf8_to_path(folder), ec);
    const std::filesystem::path base = ec ? util::utf8_to_path(folder) : folder_base;

    // Rewrite a single absolute path that lives inside the project folder to
    // its portable "subdir/file" relative form. Returns nullopt when the path
    // is empty or genuinely outside the folder (left untouched by the caller).
    const auto relativize_inside = [&](const std::string& p)
            -> std::optional<std::string> {
        if (p.empty()) return std::nullopt;
        std::error_code ecc;
        const auto abs = std::filesystem::weakly_canonical(util::utf8_to_path(p), ecc);
        const auto target = ecc ? util::utf8_to_path(p) : abs;
        std::error_code ecr;
        const auto rel = std::filesystem::relative(target, base, ecr);
        if (ecr || rel.empty() || *rel.begin() == std::filesystem::path(".."))
            return std::nullopt;
        std::string rel_utf8 = util::path_to_utf8(rel);
        std::replace(rel_utf8.begin(), rel_utf8.end(), '\\', '/');
        return rel_utf8;
    };

    const std::function<void(json&)> visit = [&](json& item) {
        if (!item.is_object()) return;
        if (item.value("type", std::string{}) == "audio") {
            const auto resolved = resolve_media_path(media_paths(item, folder));
            if (!resolved.empty()) {
                std::error_code ec2;
                const auto resolved_canon = std::filesystem::weakly_canonical(resolved, ec2);
                const auto abs = ec2 ? resolved : resolved_canon;
                std::error_code ec3;
                const auto rel = std::filesystem::relative(abs, base, ec3);
                // Inside the project folder iff the relative path exists and its
                // first component isn't ".." (i.e. it doesn't climb back out).
                if (!ec3 && !rel.empty() && *rel.begin() != std::filesystem::path("..")) {
                    std::string rel_utf8 = util::path_to_utf8(rel);
                    std::replace(rel_utf8.begin(), rel_utf8.end(), '\\', '/');
                    item["mediaPath"] = rel_utf8;
                    item.erase("mediaServerPath");
                }
            }
            // Normalise the waveform sidecar path to the portable relative form
            // too, so a project moved to a new folder keeps resolving its
            // waveforms. Absolute paths that point outside the folder are left
            // as-is (genuine external reference).
            if (item.contains("waveformPath") && item["waveformPath"].is_string()) {
                if (auto relwf = relativize_inside(item["waveformPath"].get<std::string>()))
                    item["waveformPath"] = *relwf;
            }
        }
        if (item.value("type", std::string{}) == "group" &&
            item.contains("children") && item["children"].is_array()) {
            for (auto& ch : item["children"]) visit(ch);
        }
    };
    if (doc.contains("items") && doc["items"].is_array())
        for (auto& it : doc["items"]) visit(it);
    if (doc.contains("quickPlayItems") && doc["quickPlayItems"].is_array())
        for (auto& it : doc["quickPlayItems"]) visit(it);
}


// ---------------------------------------------------------------------------
// Output Target loudness standards.
// The server is the single authority on these numbers. The client reads them
// back through settings["outputTargetLevels"] embedded in every full_document()
// / header_document() response and in the settings_patched broadcast.
// ---------------------------------------------------------------------------
struct OutputTargetLevels {
    float blue_below;            // meter reads blue below this value
    float green_min;             // green zone start
    float green_max;             // green zone end
    float yellow_min;            // yellow zone start (== green_max)
    float yellow_max;            // yellow zone end (== red threshold)
    float limiter_ceiling_db;    // true-peak limiter ceiling in dBTP
    float loudness_target_lufs;  // target for loudness normalisation
    const char* meter_unit;      // preferred unit: "LUFS" | "dBFS" | "dBTP" | "RMS"
    const char* waveform_color;  // CSS hex color for the properties-panel waveform
};

// All zone boundaries are in the same unit as meter_unit for that platform.
static const std::unordered_map<std::string, OutputTargetLevels> kOutputTargets {
    // EBU R128 — integrated loudness target -23 LUFS, max TP -1 dBTP
    {"ebu-r128",  {-28.0f, -28.0f, -20.0f, -20.0f, -1.0f,  -1.0f,  -23.0f, "LUFS", "#00e676"}},
    // Streaming (Spotify, Apple Music, YouTube) — target ~ -14 LUFS
    {"streaming", {-19.0f, -19.0f, -11.0f, -11.0f, -1.0f,  -1.0f,  -14.0f, "LUFS", "#00e676"}},
    // Radio broadcast (EBU R128 S1 / ITU BS.1770-4 radio) — target -16 LUFS
    {"radio",     {-21.0f, -21.0f, -13.0f, -13.0f, -1.0f,  -1.0f,  -16.0f, "LUFS", "#00e676"}},
    // Netflix (OAPP — Operational Audio Practice for Post) — -27 LUFS, TP -2 dBTP
    {"netflix",   {-32.0f, -32.0f, -24.0f, -24.0f, -2.0f,  -2.0f,  -27.0f, "LUFS", "#00e676"}},
    // Live / Digital Console — dBFS peaks, green comfort at -9 dBFS peak (-18 RMS)
    {"live",      {-24.0f, -24.0f, -9.0f,  -9.0f,  -0.1f,  -0.1f,  -18.0f, "dBFS", "#00e676"}},
};

static json compute_output_target_levels(const json& settings) {
    const std::string target = settings.value("outputTarget", std::string{"ebu-r128"});
    auto it = kOutputTargets.find(target);
    if (it == kOutputTargets.end()) it = kOutputTargets.find("ebu-r128");
    const auto& lv = it->second;
    float limiter_ceiling_db = lv.limiter_ceiling_db;
    if (auto override = settings.find("limiterCeilingDb");
        override != settings.end() && override->is_number()) {
        const double requested = override->get<double>();
        if (std::isfinite(requested) && requested >= -60.0 && requested <= 0.0)
            limiter_ceiling_db = static_cast<float>(requested);
    }
    return json{
        {"blueBelow",          lv.blue_below},
        {"greenMin",           lv.green_min},
        {"greenMax",           lv.green_max},
        {"yellowMin",          lv.yellow_min},
        {"yellowMax",          lv.yellow_max},
        {"redAbove",           lv.yellow_max},
        {"limiterCeilingDb",   limiter_ceiling_db},
        {"loudnessTargetLufs", lv.loudness_target_lufs},
        {"meterUnit",          lv.meter_unit},
        {"waveformColor",      lv.waveform_color},
    };
}

// Resolve the project's meter ballistics from settings.meterBallistics
// (preset id) / settings.meterBallisticsCustom ({attackMs, releaseMs,
// rmsWindowMs}, used when the preset id is "custom"). Unknown or absent
// values fall back to the engine default (digital-ppm feel).
static audio::MeterBallistics meter_ballistics_from_settings(const json& settings) {
    const std::string preset =
        settings.value("meterBallistics", std::string{"digital-ppm"});
    if (preset == "custom" &&
        settings.contains("meterBallisticsCustom") &&
        settings["meterBallisticsCustom"].is_object()) {
        const auto& c = settings["meterBallisticsCustom"];
        audio::MeterBallistics b;
        b.attack_ms     = std::clamp(c.value("attackMs",    1.0f),   0.0f, 5000.0f);
        b.release_ms    = std::clamp(c.value("releaseMs",   300.0f), 0.0f, 10000.0f);
        b.rms_window_ms = std::clamp(c.value("rmsWindowMs", 300.0f), 1.0f, 10000.0f);
        return b;
    }
    return audio::meter_ballistics_from_preset(preset)
        .value_or(audio::MeterBallistics{});
}

// Effective meter display mode: explicit settings.meterMode wins, otherwise
// the output target's recommended unit (mirrors the client's useOutputTarget
// logic). Drives the CPU gating of true-peak / loudness metering.
static std::string effective_meter_mode(const json& settings) {
    if (settings.contains("meterMode") && settings["meterMode"].is_string()) {
        return settings["meterMode"].get<std::string>();
    }
    return compute_output_target_levels(settings)
        .value("meterUnit", std::string{"LUFS"});
}

static void apply_audio_settings(audio::AudioEngine& engine, const json& settings) {
    const auto levels = compute_output_target_levels(settings);
    engine.set_master_ceiling_db(levels.value("limiterCeilingDb", -0.1f));
    engine.set_limiter_enabled(!settings.value("disableLimiter", false));
    engine.set_meter_ballistics(meter_ballistics_from_settings(settings));
    const auto mode = effective_meter_mode(settings);
    engine.set_true_peak_metering(mode == "dBTP");
    engine.set_loudness_metering(mode == "LUFS");
}

} // namespace

// ADL-visible to_json overloads — must be in liveplay::core (not anonymous namespace)
// so nlohmann's adl_serializer can find them for push_back / operator= conversions.
void to_json(json& j, const CueMeta& m) {
    j = json{
        {"id",                 m.id.value},
        {"display_name",       m.display_name},
        {"file_path",          util::path_to_utf8(m.file_path)},
        {"artist",             m.artist},
        {"title",              m.title},
        {"duration_sec",       m.duration_seconds},
        {"gain_db",            m.gain_db},
        {"fade_in_ms",         m.fade_in_ms.count()},
        {"fade_out_ms",        m.fade_out_ms.count()},
        {"ltc_enabled",        m.ltc_enabled},
        {"ltc_fps",            m.ltc_frame_rate_index},
        {"ltc_offset_ns",      static_cast<long long>(m.ltc_offset_ns.count())},
        {"ltc_start_timecode", m.ltc_start_timecode},
    };
}

void to_json(json& j, const MixerChannelMeta& m) {
    j = json{
        {"id",           m.id.value},
        {"display_name", m.display_name},
        {"gain_db",      m.gain_db},
        {"muted",        m.muted},
        {"soloed",       m.soloed},
    };
}

void to_json(json& j, const RouteSendV2& r) {
    j = json{
        {"source_channel",    r.source_channel},
        {"destination_mixer", r.destination_mixer.value},
        {"gain_db",           r.gain_db},
        {"lane",              r.lane},
    };
}

void to_json(json& j, const MixerToMasterV2& r) {
    j = json{
        {"mixer",           r.mixer.value},
        {"master_channel",  r.master_channel},
        {"gain_db",         r.gain_db},
        {"lane",            r.lane},
    };
}

void to_json(json& j, const MasterAssignment& a) {
    j = json{
        {"master_channel", a.master_channel},
        {"device",         a.device.value},
        {"hw_channel",     a.hw_channel},
    };
}

namespace {
audio::LTCFrameRate fps_index_to_rate(int idx) noexcept {
    switch (idx) {
        case 0: return audio::LTCFrameRate::Fps24;
        case 1: return audio::LTCFrameRate::Fps25;
        case 2: return audio::LTCFrameRate::Fps2997_NDF;
        case 3: return audio::LTCFrameRate::Fps2997_DF;
        default: return audio::LTCFrameRate::Fps30;
    }
}

// Convert a "HH:MM:SS:FF" (or "HH:MM:SS;FF" drop-frame) SMPTE string and a
// frame-rate index into a nanosecond offset suitable for LTCGenerator::configure().
// The offset is the timecode value at playhead position zero.
std::chrono::nanoseconds parse_smpte_timecode_to_ns(const std::string& tc,
                                                     int fps_index) noexcept {
    // Integer fps used for frame counting; real fps used for time conversion.
    static constexpr int    kFpsInt[]  = {24, 25, 30, 30, 30};
    static constexpr double kFpsReal[] = {24.0, 25.0,
                                          30000.0 / 1001.0,   // 29.97 NDF
                                          30000.0 / 1001.0,   // 29.97 DF
                                          30.0};
    const int   idx     = std::clamp(fps_index, 0, 4);
    const int   fps_int = kFpsInt[idx];
    const double fps    = kFpsReal[idx];

    int hh = 0, mm = 0, ss = 0, ff = 0;
    // Try both ':' separator (NDF) and ';' separator (DF convention).
    if (std::sscanf(tc.c_str(), "%d:%d:%d:%d", &hh, &mm, &ss, &ff) < 4)
        std::sscanf(tc.c_str(), "%d:%d:%d;%d", &hh, &mm, &ss, &ff);

    hh = std::clamp(hh, 0, 23);
    mm = std::clamp(mm, 0, 59);
    ss = std::clamp(ss, 0, 59);
    ff = std::clamp(ff, 0, fps_int - 1);

    const long long total_frames =
        static_cast<long long>(hh) * 3600LL * fps_int +
        static_cast<long long>(mm) *   60LL * fps_int +
        static_cast<long long>(ss)           * fps_int +
        static_cast<long long>(ff);

    const double seconds = static_cast<double>(total_frames) / fps;
    return std::chrono::nanoseconds{static_cast<long long>(seconds * 1e9)};
}

void apply_audio_item_levels(const json& item, const std::shared_ptr<audio::PlaybackItem>& cue) {
    // volume: 0..2 linear (matches the client). Engine takes dB.
    if (item.contains("volume") && item["volume"].is_number()) {
        const float lin = item["volume"].get<float>();
        const float db  = (lin <= 0.0001f) ? -120.0f :
                            20.0f * std::log10(lin);
        cue->set_gain_db(db);
    }
    if (item.contains("playFade") && item["playFade"].is_number()) {
        cue->set_fade_in(std::chrono::milliseconds{
            static_cast<long long>(item["playFade"].get<double>() * 1000.0)});
    }
    // Manual-stop fade-out: the UI's "STOP FADE OUT" slider writes to
    // `stopFade`, which is also used by the sequencer to begin fading
    // before natural end. We expose the larger of the two as the
    // PlaybackItem's fade_out_duration so the stop button (and global
    // stop) honour whichever value the user actually configured —
    // without breaking legacy projects that only set fadeOutDuration.
    {
        double stop_fade_sec = 0.0;
        double fade_out_dur  = 0.0;
        if (item.contains("stopFade") && item["stopFade"].is_number())
            stop_fade_sec = item["stopFade"].get<double>();
        if (item.contains("fadeOutDuration") && item["fadeOutDuration"].is_number())
            fade_out_dur = item["fadeOutDuration"].get<double>();
        const double effective = std::max(stop_fade_sec, fade_out_dur);
        cue->set_fade_out(std::chrono::milliseconds{
            static_cast<long long>(effective * 1000.0)});
    }
}

void apply_audio_item_bounds(const json& item, const std::shared_ptr<audio::PlaybackItem>& cue) {
    // outPoint: when set (> 0), engine fades out as the playhead reaches
    // that time instead of running to the file end.
    if (item.contains("outPoint") && item["outPoint"].is_number()) {
        cue->set_out_point_seconds(item["outPoint"].get<double>());
    } else {
        cue->set_out_point_seconds(0.0);  // disabled
    }

    // LTC: configure enabled/rate/offset on the PlaybackItem.
    // Routing of the synthetic LTC channel to the ltcDevice is done by the
    // caller after it releases mutex_ (via apply_ltc_device_routing()).
    const bool ltc_on = item.value("ltcEnabled", false);
    const std::string tc_str = item.value("ltcStartTimecode",
                                           std::string{"00:00:00:00"});
    const int fps_idx = item.value("ltcFrameRate", 4);
    cue->set_ltc_enabled(ltc_on);
    if (ltc_on) {
        const auto offset = parse_smpte_timecode_to_ns(tc_str, fps_idx);
        cue->set_ltc_frame_rate(fps_index_to_rate(fps_idx));
        cue->set_ltc_offset(offset);
    }
}

void apply_audio_item_properties(const json& item, const std::shared_ptr<audio::PlaybackItem>& cue) {
    apply_audio_item_levels(item, cue);
    apply_audio_item_bounds(item, cue);
}

const json* music_opening_cue(const json* item) {
    while (item && json_get_or(*item, "type", std::string{}) == "group") {
        const auto children = item->find("children");
        if (children == item->end() || !children->is_array() || children->empty() ||
            (item->contains("startBehavior") &&
             json_get_or((*item)["startBehavior"], "action", std::string{}) == "play-all")) return nullptr;
        item = &children->front();
    }
    return item && json_get_or(*item, "type", std::string{}) == "audio" ? item : nullptr;
}

std::unordered_set<std::string> music_backup_starts(const json& document) {
    std::unordered_set<std::string> starts;
    std::unordered_set<std::string> groups;
    const auto settings = document.find("settings");
    if (settings != document.end()) groups.insert(json_get_or(*settings, "backupMusicGroup", std::string{}));
    const auto root = document.find("items");
    if (root == document.end() || !root->is_array()) return starts;
    const auto visit = [&](const auto& self, const json& items, const auto& fn) -> void {
        for (const auto& item : items) {
            if (json_get_or(item, "type", std::string{}) != "group" ||
                !item.contains("children") || !item["children"].is_array()) continue;
            fn(item);
            self(self, item["children"], fn);
        }
    };
    visit(visit, *root, [&](const json& group) {
        groups.insert(json_get_or(group, "backupMusicGroup", std::string{}));
    });
    groups.erase("");
    if (groups.empty()) return starts;
    visit(visit, *root, [&](const json& group) {
        if (!groups.contains(json_get_or(group, "uuid", std::string{}))) return;
        if (const auto* child = music_opening_cue(&group))
            starts.insert(json_get_or(*child, "uuid", std::string{}));
    });
    return starts;
}

void warm_music_start(const std::shared_ptr<audio::PlaybackItem>& cue, const json& item) {
    const auto begin = json_get_or(item, "inPoint", 0.0);
    if (cue->source_changed() || cue->failed_read_pending() ||
        cue->stats().transport != audio::TransportState::Stopped || cue->has_buffered_start(begin)) return;
    {
        std::unique_lock owner{cue->preparation_mutex(), std::try_to_lock};
        if (!owner.owns_lock()) return;
    }
    const bool loop = item.contains("endBehavior") &&
        json_get_or(item["endBehavior"], "action", std::string{}) == "loop";
    const auto revision = cue->playback_revision();
    try {
        // The worker owns its decoder only. A late read can fill PCM, never start a cue.
        std::thread([cue, begin, loop, revision] {
            std::unique_lock owner{cue->preparation_mutex(), std::try_to_lock};
            if (!owner.owns_lock() || cue->playback_revision() != revision ||
                cue->stats().transport != audio::TransportState::Stopped || cue->has_buffered_start(begin)) return;
            cue->set_loop(loop, begin);
            cue->prime(2.0, begin);
        }).detach();
    } catch (const std::system_error& e) {
        Logger::warn("Music preparation worker could not start: {}", e.what());
    }
}

struct AudioPropertiesTask {
    std::promise<json> proceed;
    std::future<void> ready;
    std::future<void> done;
};

AudioPropertiesTask prepare_audio_properties(std::shared_ptr<audio::PlaybackItem> cue) {
    std::promise<void> ready, done;
    std::promise<json> proceed;
    AudioPropertiesTask task{std::move(proceed), ready.get_future(), done.get_future()};
    auto properties = task.proceed.get_future();
    std::thread([cue = std::move(cue), ready = std::move(ready), done = std::move(done),
                 properties = std::move(properties)]() mutable {
        try {
            std::unique_lock ownership{cue->preparation_mutex(), std::defer_lock};
            while (!ownership.try_lock()) {
                // A canceled coordinator drops its promise; never keep a queued native owner alive.
                if (properties.wait_for(std::chrono::milliseconds{2}) == std::future_status::ready) {
                    done.set_value(); return;
                }
            }
            ready.set_value();
            const auto item = properties.get();
            if (item.is_object()) {
                apply_audio_item_bounds(item, cue);
            }
            ownership.unlock();
            done.set_value();
        } catch (...) { done.set_exception(std::current_exception()); }
    }).detach();
    return task;
}


struct LoadedAudio {
    std::shared_ptr<audio::PlaybackItem> item;
    meta::AudioFileMetadata metadata;
    std::filesystem::path path;
    bool reused = false;
};
std::future<LoadedAudio> prepare_audio_load(audio::PlaybackItemDesc desc, json properties, bool prime,
                                            std::filesystem::path fallback = {},
                                            std::filesystem::path reusable_path = {}) {
    std::promise<LoadedAudio> result;
    auto task = result.get_future();
    std::thread([desc = std::move(desc), properties = std::move(properties), prime, fallback = std::move(fallback),
                 reusable_path = std::move(reusable_path), result = std::move(result)]() mutable {
        std::shared_ptr<audio::PlaybackItem> item;
        try {
            auto path = resolve_media_path({desc.file_path, std::move(fallback)});
            if (!reusable_path.empty() && detail::same_media_identity(path, reusable_path)) {
                result.set_value({nullptr, {}, std::move(path), true});
                return;
            }
            desc.file_path = path;
            item = std::shared_ptr<audio::PlaybackItem>(new audio::PlaybackItem(std::move(desc)), [](auto* retiring) {
                // Discarded results must not close a native decoder on a control thread.
                try { std::thread([retiring] { delete retiring; }).detach(); }
                catch (const std::system_error& error) {
                    Logger::error("Loader retirement worker failed: {}", error.what());
                    delete retiring; // shortcut: synchronous cleanup only if OS thread creation fails.
                }
            });
            if (item->load()) {
                auto metadata = meta::read_metadata(item->desc().file_path);
                apply_audio_item_properties(properties, item);
                if (prime) {
                    const auto begin = json_get_or(properties, "inPoint", 0.0);
                    item->set_loop(properties.contains("endBehavior") &&
                                   json_get_or(properties["endBehavior"], "action", std::string{}) == "loop", begin);
                    item->prime(2.0, begin);
                }
                result.set_value({item, std::move(metadata), std::move(path)});
            } else result.set_value({nullptr, {}, std::move(path)});
        } catch (...) { result.set_exception(std::current_exception()); }
    }).detach();
    return task;
}

// Owned diagnostic files must outlive native decoder close, including on Windows.
void remove_owned_diagnostic_file(std::shared_ptr<audio::PlaybackItem> item, std::filesystem::path file) {
    if (file.empty()) return;
    try {
        std::thread([item = std::move(item), file = std::move(file)] {
            if (item) item->unload();
            std::error_code ec;
            std::filesystem::remove(file, ec);
        }).detach();
    } catch (const std::system_error& error) {
        Logger::error("Diagnostic cleanup worker failed: {}", error.what());
        // shortcut: retain the generated file on OS thread exhaustion instead of blocking Stop/Close.
    }
}

} // namespace


// ---------------------------------------------------------------------------

ProjectState::ProjectState(audio::AudioEngine& engine) : engine_(engine) {
    project_session_id_ = engine_.new_cue_id().value;
    document_ = default_empty_document();
    start_sequencer();
    // Background decoder for single-item adds/media swaps (#43).
    loader_thread_ = std::thread([this] { loader_loop(); });
    loaded_routing_thread_ = std::thread([this] { loaded_routing_loop(); });
}

ProjectState::~ProjectState() {
    stop_sequencer();
    // Native tasks own their data; only their short publication coordinator is joined.
    {
        std::lock_guard lock{mirror_mutex_};
        mirror_cancel_.store(true, std::memory_order_release);
        if (load_thread_.joinable()) load_thread_.join();
        loading_audio_.store(false, std::memory_order_release);
    }
    stop_loaders();
    clear_diagnostic_cues();

    // Tear down preview infrastructure on shutdown so the audio device gets
    // released cleanly.
    if (!preview_cue_.empty()) {
        engine_.stop(preview_cue_);
        engine_.unload_cue(preview_cue_);
    }
    if (!preview_mixer_.empty()) {
        engine_.remove_mixer_channel(preview_mixer_);
    }
    if (!preview_device_.empty()) {
        engine_.close_device(preview_device_);
    }
}

// ---------------------------------------------------------------------------
// Single-item async audio load (#43)
// ---------------------------------------------------------------------------
// add_item() and update_item() must return promptly and must not hold mutex_
// across an audio decode: one large or network-mounted file used to stall every
// other request (play_item, stop, state, WS/HTTP handlers) for the whole decode.
//
// The split: under mutex_ we reserve the CueId and register a placeholder
// CueMeta (so the cue is immediately visible to find_cue / list_cues /
// item_to_cue_id and callers get a usable id synchronously), then queue the
// decode. The loader thread decodes with no ProjectState lock held and takes
// mutex_ again only for the cheap publish step.
// ---------------------------------------------------------------------------
audio::CueId ProjectState::begin_item_load_locked(const std::string& uuid,
                                                  detail::MediaPaths paths,
                                                  const json& item, bool media_changed) {
    if (uuid.empty()) return {};
    if (paths.preferred.empty()) {
        audio_load_failures_[uuid] = {"missing_media_path", std::string{}};
        return {};
    }
    audio_load_failures_.erase(uuid);

    const audio::CueId cue_id{engine_.new_cue_id()};

    // Placeholder metadata: the real artist/title/duration arrive with the
    // decode. Seed the duration from the document so the sequencer has
    // something sane if the item is fired before the load lands.
    CueMeta meta;
    meta.id        = cue_id;
    meta.file_path = paths.preferred;
    meta.display_name = item.value("displayName", std::string{});
    if (meta.display_name.empty())
        meta.display_name = util::path_to_utf8(paths.preferred.filename());
    meta.duration_seconds = json_get_or(item, "duration", 0.0);
    cues_.emplace(cue_id.value, std::move(meta));
    item_uuid_to_cue_[uuid] = cue_id;

    {
        std::lock_guard qlock{loader_mutex_};
        bool prime = item.contains("quickPlay") && item["quickPlay"].is_object();
        if (!prime && document_.contains("quickPlaySlots") && document_["quickPlaySlots"].is_array())
            for (const auto& binding : document_["quickPlaySlots"])
                if (binding.is_object() && binding.value("itemUuid", std::string{}) == uuid) { prime = true; break; }
        load_queue_.push_back(LoadRequest{uuid, cue_id, std::move(paths), media_changed, item, prime});
        pending_load_uuids_.insert_or_assign(uuid, cue_id);
    }
    loader_cv_.notify_one();
    return cue_id;
}

void ProjectState::loader_loop() {
    // shortcut: two queued jobs let one stalled source coexist with healthy imports.
    constexpr std::size_t capacity = 2;
    struct Loading {
        LoadRequest request;
        std::future<LoadedAudio> task;
    };
    std::vector<Loading> in_flight;
    in_flight.reserve(capacity);
    const auto next_available = [&] {
        // Repeated cues for one source must leave a slot for a different file.
        return std::find_if(load_queue_.begin(), load_queue_.end(), [&](const LoadRequest& request) {
            return std::none_of(in_flight.begin(), in_flight.end(), [&](const Loading& load) {
                return request.paths.preferred == load.request.paths.preferred;
            });
        });
    };
    auto next_revision_scan = std::chrono::steady_clock::now() + std::chrono::seconds{1};
    auto next_revision_check = next_revision_scan;
    std::future<MediaRevisionCandidates> revision_scan;
    std::uint64_t scan_generation{};
    for (;;) {
        const auto now = std::chrono::steady_clock::now();
        if (now >= next_revision_check) {
            try {
                if (revision_scan.valid() && revision_scan.wait_for(std::chrono::seconds{0}) == std::future_status::ready)
                    publish_media_revisions(scan_generation, revision_scan.get());
                if (!revision_scan.valid() && now >= next_revision_scan) {
                    next_revision_scan = now + std::chrono::seconds{1};
                    MediaRevisionCandidates items;
                    {
                        std::lock_guard lock{mutex_};
                        scan_generation = document_generation_;
                        if (!loading_audio_.load(std::memory_order_acquire))
                            for (const auto& [uuid, id] : item_uuid_to_cue_)
                                if (auto item = engine_.find_cue(id)) items.emplace_back(uuid, item);
                    }
                    if (!items.empty()) {
                        // shortcut: one serial sweep; use independent probes if a stalled file must not delay other revision checks.
                        std::packaged_task<MediaRevisionCandidates()> scan{[items = std::move(items)]() mutable {
                            std::erase_if(items, [](const auto& candidate) {
                                const auto item = candidate.second.lock();
                                return !item || !item->refresh_source_revision();
                            });
                            return std::move(items);
                        }};
                        auto result = scan.get_future();
                        std::thread(std::move(scan)).detach();
                        revision_scan = std::move(result);
                    }
                }
            }
            catch (const std::exception& e) { Logger::warn("Media revision check failed: {}", e.what()); }
            catch (...) { Logger::warn("Media revision check failed (unknown error)"); }
            next_revision_check = revision_scan.valid()
                ? now + std::chrono::milliseconds{100} : next_revision_scan;
        }
        const auto wake_at = in_flight.empty() ? next_revision_check
            : std::min(next_revision_check, std::chrono::steady_clock::now() + std::chrono::milliseconds{2});
        {
            std::unique_lock qlock{loader_mutex_};
            loader_cv_.wait_until(qlock, wake_at, [&] {
                return loaders_stop_ || (in_flight.size() < capacity && next_available() != load_queue_.end());
            });
            if (loaders_stop_) return;
        }
        LoadRequest req;
        std::future<LoadedAudio> task;
        {
            std::lock_guard lock{mutex_};
            std::lock_guard qlock{loader_mutex_};
            const auto stale = [&](const LoadRequest& request) {
                const auto wanted = item_uuid_to_cue_.find(request.uuid);
                const auto pending = pending_load_uuids_.find(request.uuid);
                if (wanted != item_uuid_to_cue_.end() && wanted->second == request.cue_id &&
                    pending != pending_load_uuids_.end() && pending->second == request.cue_id) return false;
                if (pending != pending_load_uuids_.end() && pending->second == request.cue_id)
                    pending_load_uuids_.erase(pending);
                return true;
            };
            std::erase_if(in_flight, [&](const Loading& load) { return stale(load.request); });
            while (!load_queue_.empty() && stale(load_queue_.front())) load_queue_.pop_front();
            const auto ready = std::find_if(in_flight.begin(), in_flight.end(), [](const Loading& load) {
                return load.task.wait_for(std::chrono::seconds{0}) == std::future_status::ready;
            });
            if (ready != in_flight.end()) {
                req = std::move(ready->request);
                task = std::move(ready->task);
                in_flight.erase(ready);
            } else if (in_flight.size() < capacity) {
                auto next = next_available();
                while (next != load_queue_.end() && stale(*next)) {
                    load_queue_.erase(next);
                    next = next_available();
                }
                if (next == load_queue_.end()) continue;
                req = std::move(*next);
                load_queue_.erase(next);
            } else continue;
        }

        // Guard the whole task — an exception escaping here would terminate the
        // process, and a decode touches the filesystem (network shares, removable
        // media) where anything can go wrong.
        try {
            if (!task.valid()) {
                audio::PlaybackItemDesc desc;
                desc.id = req.cue_id; desc.file_path = req.paths.preferred;
                desc.mix_sample_rate = engine_.config().mix_sample_rate;
                desc.render_block = engine_.config().render_block;
                task = prepare_audio_load(std::move(desc), std::move(req.properties), req.prime,
                                          std::move(req.paths.fallback));
                in_flight.push_back({std::move(req), std::move(task)});
                continue;
            }
            const auto loaded = task.get();
            const auto loaded_id = loaded.item ? req.cue_id : audio::CueId{};
            const auto& md = loaded.metadata;

            bool  publish   = false;
            json  item_snap;
            {
                std::lock_guard lock{mutex_};
                // The item may have been removed, or its media swapped again,
                // while we were decoding. Either way this cue is now an orphan.
                auto it = item_uuid_to_cue_.find(req.uuid);
                const bool still_wanted =
                    it != item_uuid_to_cue_.end() && it->second == req.cue_id;

                if (!still_wanted || loaded_id.empty()) {
                    cues_.erase(req.cue_id.value);
                    if (!still_wanted) {
                        Logger::info("ProjectState: dropped stale load for uuid='{}'",
                                     req.uuid);
                    } else {
                        // Decode failed: drop the placeholder mapping too, so the
                        // item reads as "not loaded" rather than silently dead.
                        item_uuid_to_cue_.erase(req.uuid);
                        audio_load_failures_[req.uuid] = {
                            "decoder_init_failed", util::path_to_utf8(loaded.path)};
                        Logger::warn("ProjectState: failed to load item uuid='{}' ('{}')",
                                     req.uuid, util::path_to_utf8(loaded.path));
                    }
                } else {
                    audio_load_failures_.erase(req.uuid);
                    auto cm_it = cues_.find(req.cue_id.value);
                    if (cm_it != cues_.end()) {
                        auto& meta = cm_it->second;
                        meta.file_path = loaded.path;
                        if (!md.title.empty()) meta.display_name = md.title;
                        meta.artist = md.artist;
                        meta.title  = md.title;
                        if (md.duration.count() > 0) {
                            meta.duration_seconds =
                                static_cast<double>(md.duration.count()) / 1000.0;
                        }
                    }
                    // Re-read the document node: the operator may have changed
                    // volume/fades/out point while the decode was running.
                    for_each_item(document_, [&](json& it2, const std::string&) {
                        if (it2.value("uuid", std::string{}) == req.uuid)
                            item_snap = it2;
                    });
                    if (item_snap.is_object())
                        apply_item_properties_locked(item_snap, loaded.item);
                    engine_.adopt_cue(loaded.item);
                    queue_loaded_routing(document_generation_, false);
                    publish = true;
                }
            }

            if (publish) {
                Logger::info("ProjectState: loaded item uuid='{}' cue='{}'",
                             req.uuid, req.cue_id.value);
                if (req.media_changed) {
                    std::function<void(const json&)> cb;
                    std::string session;
                    {
                        std::lock_guard lock{mutex_};
                        const auto current = item_uuid_to_cue_.find(req.uuid);
                        if (current != item_uuid_to_cue_.end() && current->second == req.cue_id) {
                            cb = ui_state_broadcaster_; session = project_session_id_;
                        }
                    }
                    const auto item = engine_.find_cue(req.cue_id);
                    if (cb && item) cb(json{{"type", "doc_patch"}, {"op", "media_changed"},
                        {"item_uuid", req.uuid}, {"reloaded", true}, {"path", util::path_to_utf8(loaded.path)},
                        {"file_revision", item->source_revision()}, {"project_session_id", session}});
                }
            }
        } catch (const std::exception& e) {
            {
                std::lock_guard lock{mutex_};
                auto it = item_uuid_to_cue_.find(req.uuid);
                if (it != item_uuid_to_cue_.end() && it->second == req.cue_id) {
                    cues_.erase(req.cue_id.value);
                    item_uuid_to_cue_.erase(it);
                    audio_load_failures_[req.uuid] = {
                        "load_exception", util::path_to_utf8(req.paths.preferred)};
                }
            }
            Logger::error("ProjectState loader: uuid='{}' threw: {}", req.uuid, e.what());
        } catch (...) {
            {
                std::lock_guard lock{mutex_};
                auto it = item_uuid_to_cue_.find(req.uuid);
                if (it != item_uuid_to_cue_.end() && it->second == req.cue_id) {
                    cues_.erase(req.cue_id.value);
                    item_uuid_to_cue_.erase(it);
                    audio_load_failures_[req.uuid] = {
                        "load_exception", util::path_to_utf8(req.paths.preferred)};
                }
            }
            Logger::error("ProjectState loader: uuid='{}' threw (unknown).", req.uuid);
        }

        // An obsolete completion must not clear a newer request for this UUID.
        {
            std::lock_guard qlock{loader_mutex_};
            const auto current = pending_load_uuids_.find(req.uuid);
            if (current != pending_load_uuids_.end() && current->second == req.cue_id)
                pending_load_uuids_.erase(current);
        }
    }
}

void ProjectState::prepare_startup_output() {
    std::lock_guard lock{mutex_};
    queue_loaded_routing(document_generation_, /*apply_program=*/false);
}

void ProjectState::queue_loaded_routing(std::uint64_t generation, bool apply_program, bool apply_main) {
    std::lock_guard lock{loader_mutex_};
    if (loaders_stop_ || (loaded_routing_ && loaded_routing_->generation > generation)) return;
    const auto stop = stop_revision();
    if (loaded_routing_ && loaded_routing_->generation == generation && loaded_routing_->stop == stop) {
        apply_program |= loaded_routing_->apply_program;
        apply_main |= loaded_routing_->apply_main;
    }
    loaded_routing_ = LoadedRoutingRequest{generation, stop, apply_program, apply_main};
    loaded_routing_cv_.notify_one();
}

void ProjectState::loaded_routing_loop() {
    for (;;) {
        LoadedRoutingRequest request;
        {
            std::unique_lock lock{loader_mutex_};
            loaded_routing_cv_.wait(lock, [&] { return loaders_stop_ || loaded_routing_.has_value(); });
            if (loaders_stop_) return;
            request = *loaded_routing_;
            loaded_routing_.reset();
        }
        try {
            std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
            const auto intent = playback_intent_revision_;
            const auto current = [&] {
                return request.generation == document_generation_ && request.stop == stop_revision() &&
                       intent == playback_intent_revision_;
            };
            if (!current()) continue;
            prepare_music_backups();
            // shortcut: background routing is sequential; deliberate GO prepares its own output.
            if (request.apply_program) {
                apply_program_output(lifecycle_lock);
            } else if (request.apply_main) {
                ensure_program_main(lifecycle_lock, current, true);
            }
            if (current()) apply_ltc_device_routing({}, &lifecycle_lock);
        } catch (const std::exception& e) {
            Logger::warn("Loaded audio routing failed: {}", e.what());
        }
    }
}

void ProjectState::prepare_music_backups() {
    std::lock_guard lock{mutex_};
    const auto starts = music_backup_starts(document_);
    if (starts.empty()) return;
    for_each_item(document_, [&](json& item, const std::string&) {
        const auto uuid = json_get_or(item, "uuid", std::string{});
        const auto id = item_uuid_to_cue_.find(uuid);
        if (!starts.contains(uuid) || id == item_uuid_to_cue_.end()) return;
        if (auto cue = engine_.find_cue(id->second)) warm_music_start(cue, item);
    });
}

void ProjectState::prepare_music_target(const std::string& uuid) {
    if (uuid.empty()) return;
    std::lock_guard lock{mutex_};
    for_each_item(document_, [&](json& item, const std::string&) {
        if (json_get_or(item, "uuid", std::string{}) != uuid) return;
        const auto* leaf = music_opening_cue(&item);
        if (!leaf) return;
        const auto id = item_uuid_to_cue_.find(json_get_or(*leaf, "uuid", std::string{}));
        if (id != item_uuid_to_cue_.end())
            if (auto cue = engine_.find_cue(id->second)) warm_music_start(cue, *leaf);
    });
}

void ProjectState::stop_loaders() {
    {
        std::lock_guard qlock{loader_mutex_};
        loaders_stop_ = true;
    }
    loader_cv_.notify_all();
    loaded_routing_cv_.notify_all();
    if (loader_thread_.joinable()) loader_thread_.join();
    if (loaded_routing_thread_.joinable()) loaded_routing_thread_.join();
    // No coordinator can publish after this join.
    {
        std::lock_guard qlock{loader_mutex_};
        load_queue_.clear();
        pending_load_uuids_.clear();
    }
}

void ProjectState::publish_media_revisions(std::uint64_t generation, const MediaRevisionCandidates& changed) {
    for (const auto& [uuid, candidate] : changed) {
        const auto item = candidate.lock();
        if (!item) continue;
        const bool already_changed = item->source_changed();
        std::unique_lock operation_lock{project_operation_mutex_, std::try_to_lock};
        if (!operation_lock.owns_lock()) continue;
        std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
        std::function<void(const json&)> cb;
        {
            std::lock_guard lock{mutex_};
            const auto current = item_uuid_to_cue_.find(uuid);
            if (generation != document_generation_ || current == item_uuid_to_cue_.end() || current->second != item->id() ||
                loading_audio_.load(std::memory_order_acquire)) continue;
            item->invalidate_source();
            if (item->stats().transport == audio::TransportState::Stopped) {
                {
                    std::lock_guard slock{sequencer_mutex_};
                    if (std::any_of(sequenced_items_.begin(), sequenced_items_.end(),
                        [&](const SequencedItem& si) { return si.cue_id == item->id(); })) continue;
                }
                json snapshot;
                for_each_item(document_, [&](json& candidate, const std::string&) {
                    if (candidate.value("uuid", std::string{}) == uuid) snapshot = candidate;
                });
                if (!snapshot.is_object()) continue;
                engine_.unload_cue(item->id());
                cues_.erase(item->id().value);
                begin_item_load_locked(uuid, {item->desc().file_path, {}}, snapshot, true);
            } else if (!already_changed) cb = ui_state_broadcaster_;
        }
        if (cb) cb(json{{"type", "doc_patch"}, {"op", "media_changed"},
            {"item_uuid", uuid}, {"reloaded", false}, {"path", util::path_to_utf8(item->desc().file_path)},
            {"project_session_id", project_session_id()}});
    }
}

bool ProjectState::item_ready_to_play(const std::string& uuid) const {
    {
        std::lock_guard qlock{loader_mutex_};
        if (pending_load_uuids_.contains(uuid)) return false;
    }
    audio::CueId cue;
    {
        std::lock_guard lock{mutex_};
        const auto it = item_uuid_to_cue_.find(uuid);
        if (it == item_uuid_to_cue_.end()) return false;
        cue = it->second;
    }
    const auto item = engine_.find_cue(cue);
    return item && !item->source_changed();
}

void ProjectState::start_async_mirror() {
    // Revoke and join the previous coordinator; native file tasks retain their own lifetime.
    std::lock_guard mirror_lock{mirror_mutex_};
    mirror_cancel_.store(true, std::memory_order_release);
    if (load_thread_.joinable()) load_thread_.join();
    mirror_cancel_.store(false, std::memory_order_release);

    // Apply the new project's output contract before any decoded cue can
    // become playable; a large project must not inherit the prior ceiling.
    json settings_snap;
    std::uint64_t mirror_generation{};
    {
        std::lock_guard lock{mutex_};
        settings_snap = document_.value("settings", json::object());
        mirror_generation = document_generation_;
    }
    apply_audio_settings(engine_, settings_snap);

    loading_audio_.store(true, std::memory_order_release);
    load_progress_loaded_.store(0, std::memory_order_release);
    load_progress_total_.store(0, std::memory_order_release);

    load_thread_ = std::thread([this, mirror_generation] {
        try {
            // Phase 1: snapshot what we need to load under a brief lock.
            std::unordered_map<std::string, detail::MediaPaths> candidates;
            std::unordered_map<std::string, json> item_snaps;
            std::unordered_set<std::string> quick_play_uuids;
            std::unordered_set<std::string> backup_uuids;
            struct MirrorLoad {
                std::string uuid;
                audio::CueId previous;
                std::filesystem::path reusable_path;
                audio::CueId cue_id;
                std::future<LoadedAudio> task;
            };
            std::deque<MirrorLoad> jobs;
            std::size_t unresolved_media = 0;
            {
                std::lock_guard lock{mutex_};
                if (document_generation_ != mirror_generation || mirror_cancel_.load(std::memory_order_acquire)) return;
                json& doc = document_;
                backup_uuids = music_backup_starts(doc);
                audio_load_failures_.clear();
                candidates = media_paths_by_uuid(doc);
                for_each_item(doc, [&](json& item, const std::string&) {
                    if (item.value("type", std::string{}) != "audio") return;
                    const std::string uuid = item.value("uuid", std::string{});
                    if (uuid.empty()) return;
                    item_snaps.emplace(uuid, item);
                    if (item.contains("quickPlay") && item["quickPlay"].is_object())
                        quick_play_uuids.insert(uuid);
                    if (candidates.at(uuid).preferred.empty()) {
                        audio_load_failures_[uuid] = {
                            "missing_media_path", std::string{}};
                        ++unresolved_media;
                    }
                });
                if (doc.contains("quickPlaySlots") && doc["quickPlaySlots"].is_array()) {
                    for (const auto& c : doc["quickPlaySlots"]) {
                        if (c.is_object()) {
                            const std::string u = c.value("itemUuid", std::string{});
                            if (!u.empty()) quick_play_uuids.insert(u);
                        }
                    }
                }

                // Withdraw cues whose files are no longer referenced before probing storage.
                for (auto it = item_uuid_to_cue_.begin(); it != item_uuid_to_cue_.end();) {
                    const auto wanted = candidates.find(it->first);
                    const auto cue = cues_.find(it->second.value);
                    if (wanted == candidates.end() || wanted->second.preferred.empty() || cue == cues_.end() ||
                        (!detail::same_media_identity(cue->second.file_path, wanted->second.preferred) &&
                         !detail::same_media_identity(cue->second.file_path, wanted->second.fallback))) {
                        engine_.unload_cue(it->second);
                        cues_.erase(it->second.value);
                        it = item_uuid_to_cue_.erase(it);
                    } else {
                        ++it;
                    }
                }
                for (const auto& [uuid, paths] : candidates) {
                    if (paths.preferred.empty()) continue;
                    const auto existing = item_uuid_to_cue_.find(uuid);
                    if (existing == item_uuid_to_cue_.end()) {
                        jobs.push_back({uuid, {}, {}, {}, {}});
                    } else if (!paths.fallback.empty() && paths.preferred != paths.fallback &&
                               engine_.find_cue(existing->second)) {
                        jobs.push_back({uuid, existing->second, cues_.at(existing->second.value).file_path, {}, {}});
                    }
                    // A queued placeholder owns its own lookup and publication.
                }
            }

            // Each worker resolves and prepares one source. A ready result frees its slot immediately.
            load_progress_total_.store(jobs.size() + unresolved_media, std::memory_order_release);
            const unsigned hw = std::thread::hardware_concurrency();
            const std::size_t concurrency = hw > 2 ? hw - 1 : 2;
            Logger::info("ProjectState: async-mirroring {} items ({} workers).", jobs.size(), concurrency);
            std::vector<MirrorLoad> in_flight;
            in_flight.reserve(std::min(concurrency, jobs.size()));
            std::unordered_set<std::string> published;
            const auto completed = [](const MirrorLoad& job) {
                return job.task.wait_for(std::chrono::seconds{0}) == std::future_status::ready;
            };
            auto next_identity_check = std::chrono::steady_clock::now();
            while (!jobs.empty() || !in_flight.empty()) {
                if (mirror_cancel_.load(std::memory_order_acquire)) return;
                while (in_flight.size() < concurrency && !jobs.empty()) {
                    if (mirror_cancel_.load(std::memory_order_acquire)) return;
                    const auto next = std::find_if(jobs.begin(), jobs.end(), [&](const MirrorLoad& candidate) {
                        const auto& preferred = candidates.at(candidate.uuid).preferred;
                        return std::none_of(in_flight.begin(), in_flight.end(), [&](const MirrorLoad& load) {
                            return candidates.at(load.uuid).preferred == preferred;
                        });
                    });
                    if (next == jobs.end()) break;
                    auto job = std::move(*next);
                    jobs.erase(next);
                    const auto& paths = candidates.at(job.uuid);
                    audio::PlaybackItemDesc desc;
                    desc.id = job.cue_id = engine_.new_cue_id();
                    desc.file_path = paths.preferred;
                    desc.mix_sample_rate = engine_.config().mix_sample_rate;
                    desc.render_block = engine_.config().render_block;
                    try {
                        job.task = prepare_audio_load(std::move(desc), std::move(item_snaps.at(job.uuid)),
                            quick_play_uuids.contains(job.uuid) || backup_uuids.contains(job.uuid),
                            paths.fallback, std::move(job.reusable_path));
                    } catch (...) {
                        std::promise<LoadedAudio> failure;
                        job.task = failure.get_future();
                        failure.set_exception(std::current_exception());
                    }
                    in_flight.push_back(std::move(job));
                }
                const auto now = std::chrono::steady_clock::now();
                if (now < next_identity_check && std::none_of(in_flight.begin(), in_flight.end(), completed)) {
                    std::this_thread::sleep_for(std::chrono::milliseconds{2});
                    continue;
                }
                next_identity_check = now + std::chrono::milliseconds{100};
                std::lock_guard lock{mutex_};
                if (document_generation_ != mirror_generation || mirror_cancel_.load(std::memory_order_acquire)) return;
                const auto folder = document_.value("folderPath", std::string{});
                std::unordered_map<std::string, json*> current_items;
                for_each_item(document_, [&](json& item, const std::string&) {
                    if (item.value("type", std::string{}) == "audio")
                        current_items.emplace(item.value("uuid", std::string{}), &item);
                });
                for (auto it = in_flight.begin(); it != in_flight.end();) {
                    const auto doc_item = current_items.find(it->uuid);
                    const auto& paths = candidates.at(it->uuid);
                    const auto current = item_uuid_to_cue_.find(it->uuid);
                    const auto current_id = current == item_uuid_to_cue_.end() ? audio::CueId{} : current->second;
                    // A newer media edit or queued import owns publication for this UUID.
                    if (doc_item == current_items.end() || current_id != it->previous ||
                        media_paths(*doc_item->second, folder) != paths) {
                        it = in_flight.erase(it);
                        load_progress_total_.fetch_sub(1, std::memory_order_release);
                        continue;
                    }
                    if (!completed(*it)) { ++it; continue; }
                    auto job = std::move(*it);
                    it = in_flight.erase(it);

                    try {
                        const auto loaded = job.task.get();
                        if (!loaded.reused) {
                            if (!job.previous.empty()) {
                                engine_.unload_cue(job.previous);
                                cues_.erase(job.previous.value);
                                item_uuid_to_cue_.erase(current);
                            }
                            if (!loaded.item) {
                                audio_load_failures_[job.uuid] = {"decoder_init_failed", util::path_to_utf8(loaded.path)};
                                Logger::warn("ProjectState: load failed uuid='{}'", job.uuid);
                                continue;
                            }
                            CueMeta meta;
                            meta.id = job.cue_id;
                            meta.file_path = loaded.path;
                            const auto& md = loaded.metadata;
                            meta.display_name = md.title.empty() ? util::path_to_utf8(loaded.path.filename()) : md.title;
                            meta.artist = md.artist;
                            meta.title = md.title;
                            meta.duration_seconds = static_cast<double>(md.duration.count()) / 1000.0;
                            cues_.emplace(job.cue_id.value, std::move(meta));
                            apply_item_properties_locked(*doc_item->second, loaded.item);
                            engine_.adopt_cue(loaded.item);
                            item_uuid_to_cue_.emplace(job.uuid, job.cue_id);
                            audio_load_failures_.erase(job.uuid);
                            published.insert(job.cue_id.value);
                        }
                        load_progress_loaded_.fetch_add(1, std::memory_order_release);
                    } catch (const std::exception& e) {
                        Logger::warn("ProjectState: load failed uuid='{}': {}", job.uuid, e.what());
                        if (engine_.find_cue(job.cue_id)) engine_.unload_cue(job.cue_id);
                        cues_.erase(job.cue_id.value);
                        const auto failed = item_uuid_to_cue_.find(job.uuid);
                        if (failed != item_uuid_to_cue_.end() && failed->second == job.cue_id)
                            item_uuid_to_cue_.erase(failed);
                        audio_load_failures_[job.uuid] = {"load_exception", util::path_to_utf8(paths.preferred)};
                    }
                }
            }

            // Reused cues keep their buffers. New cues already have the latest properties.
            std::vector<std::pair<std::string, std::shared_ptr<audio::PlaybackItem>>> native_properties;
            {
                std::lock_guard lock{mutex_};
                if (document_generation_ != mirror_generation || mirror_cancel_.load(std::memory_order_acquire)) return;
                for_each_item(document_, [&](json& item, const std::string&) {
                    if (item.value("type", std::string{}) != "audio") return;
                    const auto uuid = item.value("uuid", std::string{});
                    const auto found = item_uuid_to_cue_.find(uuid);
                    if (found == item_uuid_to_cue_.end() || published.contains(found->second.value)) return;
                    if (auto cue = engine_.find_cue(found->second)) {
                        apply_audio_item_levels(item, cue);
                        native_properties.emplace_back(uuid, std::move(cue));
                    }
                });
            }
            for (const auto& [uuid, cue] : native_properties) {
                if (mirror_cancel_.load(std::memory_order_acquire)) return;
                auto task = prepare_audio_properties(cue);
                while (task.ready.wait_for(std::chrono::milliseconds{2}) != std::future_status::ready)
                    if (mirror_cancel_.load(std::memory_order_acquire)) return;
                task.ready.get();
                json properties;
                {
                    std::lock_guard lock{mutex_};
                    const auto current = item_uuid_to_cue_.find(uuid);
                    if (document_generation_ == mirror_generation && current != item_uuid_to_cue_.end() && current->second == cue->id())
                        for_each_item(document_, [&](json& item, const std::string&) {
                            if (item.value("uuid", std::string{}) == uuid) properties = item;
                        });
                }
                task.proceed.set_value(properties);
                while (task.done.wait_for(std::chrono::milliseconds{2}) != std::future_status::ready)
                    if (mirror_cancel_.load(std::memory_order_acquire)) return;
                task.done.get();
                if (!properties.is_object()) continue;
                std::unique_lock ownership{cue->preparation_mutex(), std::try_to_lock};
                if (!ownership.owns_lock()) continue;
                std::lock_guard lock{mutex_};
                const auto current = item_uuid_to_cue_.find(uuid);
                if (document_generation_ != mirror_generation || current == item_uuid_to_cue_.end() || current->second != cue->id()) continue;
                const bool enabled = properties.value("ltcEnabled", false);
                const int rate = properties.value("ltcFrameRate", 4);
                const auto timecode = properties.value("ltcStartTimecode", std::string{"00:00:00:00"});
                const auto offset = parse_smpte_timecode_to_ns(timecode, rate);
                if (cue->ltc_enabled() != enabled || (enabled && (cue->ltc_frame_rate() != fps_index_to_rate(rate) || cue->ltc_offset() != offset))) continue;
                auto meta = cues_.find(cue->id().value);
                if (meta != cues_.end()) {
                    meta->second.ltc_enabled = enabled;
                    if (enabled) {
                        meta->second.ltc_frame_rate_index = rate;
                        meta->second.ltc_start_timecode = timecode;
                        meta->second.ltc_offset_ns = offset;
                    }
                }
            }
            // New QuickPlays are primed by owned file tasks; reused cues keep their live buffers.
        } catch (const std::exception& e) {
            Logger::error("async mirror threw: {}", e.what());
        }
        loading_audio_.store(false, std::memory_order_release);
        if (!mirror_cancel_.load(std::memory_order_acquire)) queue_loaded_routing(mirror_generation, true);
    });
}

void ProjectState::reset() {
    std::lock_guard operation_lock{project_operation_mutex_};
    {
        std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
        ++playback_intent_revision_;
    }
    {
        std::lock_guard qlock{loader_mutex_};
        load_queue_.clear();
        pending_load_uuids_.clear();
    }
    loader_cv_.notify_all();

    // Quiesce any in-flight async mirror BEFORE taking mutex_. The mirror
    // worker acquires mutex_ in its phases, so joining it while we held the
    // lock would deadlock. mirror_mutex_ also serialises us against a
    // concurrent start_async_mirror(). Without this, a half-finished mirror
    // would repopulate cues_/item_uuid_to_cue_ right after we clear them and
    // leave dangling engine cues — the source of the crash when the next
    // project is opened.
    {
        std::lock_guard mirror_lock{mirror_mutex_};
        mirror_cancel_.store(true, std::memory_order_release);
        if (load_thread_.joinable()) load_thread_.join();
    }
    loading_audio_.store(false, std::memory_order_release);
    load_progress_loaded_.store(0, std::memory_order_release);
    load_progress_total_.store(0, std::memory_order_release);
    std::scoped_lock preparation_lock{playback_preparation_mutex_, preview_preparation_mutex_};
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    cancel_prepared_follows();
    update_crash_resume_state({}, {}, 0.0);

    // Drop the sequencer's tracking list so its 50 ms loop stops dereferencing
    // cues we're about to unload (auto-advance / crossfade against a project
    // we've just closed).
    {
        std::lock_guard slock{sequencer_mutex_};
        sequenced_items_.clear();
        duck_owners_.clear();
        playback_generations_.cancel_all();
        group_runs_.clear();
    }
    next_item_override_.clear(); next_item_override_manual_ = false; next_item_for_go_only_ = false;
    (void)stop_card_item(active_card_uuid());
    clear_diagnostic_cues();

    // Project reset is the lifetime boundary for override routing. Preview and
    // Main keep their independent references when they share the device.
    release_device_routings();

    // Clearing Up Next below is announced once the show lock is released:
    // a silent clear left the closed show's Up Next on every client.
    bool had_next = false;
    {
        std::lock_guard lock{mutex_};
        had_next = !next_item_override_.empty();
    }
    struct AnnounceClearedNext {
        ProjectState& state;
        bool armed;
        ~AnnounceClearedNext() { if (armed) state.announce_cleared_next_item(); }
    } announce_cleared_next{*this, had_next};

    std::lock_guard lock{mutex_};

    // Stop and unload every engine cue. Clearing the bookkeeping maps alone is
    // not enough — the PlaybackItems live in the engine and keep playing until
    // explicitly unloaded, which is why a closed project kept making sound.
    engine_.stop_all();
    for (auto& [_, id] : item_uuid_to_cue_) engine_.unload_cue(id);

    // Tear down any active preview cue too (its decoder outlives the maps).
    if (!preview_cue_.empty()) {
        engine_.stop(preview_cue_);
        engine_.unload_cue(preview_cue_);
        preview_cue_ = {};
    }
    preview_item_uuid_.clear();
    ++preview_state_revision_;

    cues_.clear();
    mixers_.clear();
    item_routes_.clear();
    mixer_routes_.clear();
    master_assignments_.clear();
    item_uuid_to_cue_.clear();
    group_gains_.clear();
    audio_load_failures_.clear();
    // The selection and the trigger-order stamps belong to the project that is
    // going away; carrying them into the next one would leave control surfaces
    // pointing at uuids that no longer exist. Show Mode and the locale are
    // operator preferences, not project data, so they survive the reset.
    selected_item_uuid_.clear();
    item_trigger_seq_.clear();
    project_name_ = "Untitled";
    project_file_path_.clear();
    document_ = default_empty_document();
    pending_repair_info_ = {};
    mark_content_saved_locked();
    ++document_generation_;
    ++project_open_revision_;
    project_session_id_ = engine_.new_cue_id().value;
    apply_audio_settings(engine_, document_["settings"]);
    apply_to_engine_locked();
}

json ProjectState::default_empty_document() {
    // Mirror the client-side `Project` interface defaults so a fresh server
    // session looks identical to what `createNewProject` would have produced
    // on the client side. Field names are camelCase to match the client.
    return json{
        {"name",              "Untitled"},
        {"version",           "2.0.0"},
        {"folderPath",        ""},
        {"items",             json::array()},
        {"quickPlaySlots",    json::array()},
        {"quickPlaySlotKeys", json::object()},
        {"playbackKeys",      json::object()},
        {"quickPlayItems",    json::array()},
        {"theme",             json{{"mode", "dark"}, {"accentColor", "#315FCF"}}},
        {"settings",          json{
            {"defaultOutputDevice", nullptr},
            {"previewDevice",       nullptr},
            {"ltcDevice",           nullptr},
            {"outputTarget",        "live"},
            {"meterMode",           "dBFS"},
            {"quickPlaySlotCount",  16},
            {"cycleTrackColors",            true},
        }},
        {"createdAt",         ""},
        {"lastModified",      ""},
    };
}


// ---------------------------------------------------------------------------
// Document walker — visits every item (audio + group) in the document, depth
// first. Visits the item itself then recurses into group children.
// ---------------------------------------------------------------------------
void ProjectState::for_each_item(json& doc,
                                 const std::function<void(json&, const std::string&)>& visit) {
    std::function<void(json&, const std::string&)> walk;
    walk = [&](json& arr, const std::string& parent_uuid) {
        if (!arr.is_array()) return;
        for (auto& it : arr) {
            if (!it.is_object()) continue;
            visit(it, parent_uuid);
            if (it.value("type", std::string{}) == "group" &&
                it.contains("children") && it["children"].is_array()) {
                walk(it["children"], it.value("uuid", std::string{}));
            }
        }
    };
    if (doc.contains("items") && doc["items"].is_array()) {
        walk(doc["items"], "");
    }
    // quickPlayItems are flat (no groups inside) but use the same walker for
    // consistency.
    if (doc.contains("quickPlayItems") && doc["quickPlayItems"].is_array()) {
        for (auto& it : doc["quickPlayItems"]) {
            if (it.is_object()) visit(it, "");
        }
    }
}

std::unordered_map<std::string, detail::MediaPaths> ProjectState::media_paths_by_uuid(json& doc) {
    std::unordered_map<std::string, detail::MediaPaths> paths;
    const auto folder = doc.value("folderPath", std::string{});
    for_each_item(doc, [&](json& item, const std::string&) {
        if (item.value("type", std::string{}) != "audio") return;
        const auto uuid = item.value("uuid", std::string{});
        if (!uuid.empty()) paths.emplace(uuid, media_paths(item, folder));
    });
    return paths;
}

// ---------------------------------------------------------------------------
// Remove item cues after deletion or conversion to non-audio media.
// The caller closes their decoders after releasing document/lifecycle ownership.
// ---------------------------------------------------------------------------
std::vector<audio::CueId> ProjectState::retire_missing_item_cues_locked() {
    std::unordered_set<std::string> audio_uuids;
    for_each_item(document_, [&](json& item, const std::string&) {
        if (item.value("type", std::string{}) == "audio")
            audio_uuids.insert(item.value("uuid", std::string{}));
    });
    std::erase_if(audio_load_failures_, [&](const auto& entry) {
        return !audio_uuids.contains(entry.first);
    });
    std::vector<audio::CueId> retiring;
    for (auto it = item_uuid_to_cue_.begin(); it != item_uuid_to_cue_.end();) {
        if (audio_uuids.contains(it->first)) { ++it; continue; }
        if (auto cue = engine_.find_cue(it->second)) cue->stop_now();
        retiring.push_back(it->second);
        cues_.erase(it->second.value);
        it = item_uuid_to_cue_.erase(it);
    }
    return retiring;
}

// ---------------------------------------------------------------------------
// Push one document item's engine-visible properties onto its PlaybackItem.
// Caller holds mutex_. The loader still owns the stopped cue exclusively.
// ---------------------------------------------------------------------------
void ProjectState::apply_item_properties_locked(const json& item,
                                                const std::shared_ptr<audio::PlaybackItem>& cue) {
    apply_audio_item_properties(item, cue);
    cue->set_group_gain_linear(group_gain_locked(item.value("uuid", std::string{})));
    const bool ltc_on = item.value("ltcEnabled", false);
    const std::string tc_str = item.value("ltcStartTimecode", std::string{"00:00:00:00"});
    const int fps_idx = item.value("ltcFrameRate", 4);
    if (ltc_on) {
        const auto offset = parse_smpte_timecode_to_ns(tc_str, fps_idx);
        auto cm_it = cues_.find(cue->id().value);
        if (cm_it != cues_.end()) {
            cm_it->second.ltc_enabled          = true;
            cm_it->second.ltc_frame_rate_index = fps_idx;
            cm_it->second.ltc_offset_ns        = offset;
            cm_it->second.ltc_start_timecode   = tc_str;
        }
    }
}

// ---------------------------------------------------------------------------
float ProjectState::group_gain_locked(const std::string& uuid) const {
    const auto level = group_gains_.find(uuid);
    return level == group_gains_.end() ? 1.0f : level->second;
}

void ProjectState::cache_group_gains_locked(const json& items, float parent_gain) {
    if (!items.is_array()) return;
    for (const auto& item : items) {
        const auto type = json_get_or(item, "type", std::string{});
        const auto uuid = json_get_or(item, "uuid", std::string{});
        if (type == "group") {
            const auto saved_db = json_get_or(item, "groupGainDb", 0.0);
            const auto db = std::isfinite(saved_db) ? static_cast<float>(std::clamp(saved_db, -60.0, 0.0)) : 0.0f;
            const float gain = parent_gain * audio::db_to_linear_precise(db);
            if (gain != 1.0f) group_gains_.insert_or_assign(uuid, gain);
            if (item.contains("children")) cache_group_gains_locked(item["children"], gain);
        } else if (type == "audio" && parent_gain != 1.0f) {
            group_gains_.insert_or_assign(uuid, parent_gain);
        }
    }
}

void ProjectState::refresh_group_gains_locked() {
    const auto previous = std::move(group_gains_);
    group_gains_.clear();
    if (document_.contains("items")) cache_group_gains_locked(document_["items"], 1.0f);
    for (const auto& [uuid, id] : item_uuid_to_cue_) {
        const auto old = previous.find(uuid);
        const auto gain = group_gain_locked(uuid);
        if (gain != (old == previous.end() ? 1.0f : old->second))
            if (auto cue = engine_.find_cue(id)) cue->set_group_gain_linear(gain);
    }
    if (auto preview = engine_.find_cue(preview_cue_))
        preview->set_group_gain_linear(group_gain_locked(preview_item_uuid_));
}

// ---------------------------------------------------------------------------
// Cue mutations (control thread)
// ---------------------------------------------------------------------------
audio::CueId ProjectState::add_cue_from_file(const std::filesystem::path& file,
                                             std::string display_name) {
    std::string session;
    std::vector<std::pair<std::string, std::filesystem::path>> candidates;
    {
        std::lock_guard lock{mutex_};
        session = project_session_id_;
        candidates.reserve(cues_.size());
        for (const auto& [id, cue] : cues_) {
            if (cue.file_path == file) return audio::CueId{id};
            candidates.emplace_back(id, cue.file_path);
        }
    }
    // Reuse the mirrored cue, including path aliases, without probing under Stop All's lock.
    const auto canonicalize = [](const std::filesystem::path& path) {
        std::error_code ec;
        const auto canonical = std::filesystem::weakly_canonical(path, ec);
        return ec ? path : canonical;
    };
    const auto want = canonicalize(file);
    for (const auto& [id, path] : candidates) {
        if (canonicalize(path) != want) continue;
        std::lock_guard lock{mutex_};
        if (project_session_id_ != session) return {};
        const auto cue = cues_.find(id);
        if (cue != cues_.end() && cue->second.file_path == path) return audio::CueId{id};
    }
    if (project_session_id() != session) return {};
    const auto cue_id = engine_.load_cue(file);
    if (cue_id.empty()) return {};

    // Populate artist/title/duration via TagLib (best-effort; never fatal).
    const auto md = meta::read_metadata(file);

    CueMeta meta;
    meta.id           = cue_id;
    meta.display_name = display_name.empty()
                          ? (md.title.empty() ? util::path_to_utf8(file.filename()) : md.title)
                          : std::move(display_name);
    meta.file_path    = file;
    meta.artist       = md.artist;
    meta.title        = md.title;
    meta.duration_seconds = static_cast<double>(md.duration.count()) / 1000.0;
    {
        std::lock_guard lock{mutex_};
        if (project_session_id_ == session) {
            cues_.emplace(cue_id.value, std::move(meta));
            return cue_id;
        }
    }
    engine_.unload_cue(cue_id);
    return {};
}

DiagnosticCueResult ProjectState::add_av_sync_diagnostic_cue(
    const std::filesystem::path& file,
    const std::string& output_device_id,
    std::filesystem::path owned_file) {
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    const auto intent = playback_intent_revision_;
    const auto generation = document_generation_;

    const std::string requested_device =
        output_device_id.empty() ? "default" : output_device_id;
    const auto default_output = [&]() -> std::string {
        std::lock_guard lock{mutex_};
        const auto settings = document_.find("settings");
        if (settings != document_.end() && settings->is_object()) {
            const auto output = settings->find("defaultOutputDevice");
            if (output != settings->end() && output->is_string()) return output->get<std::string>();
        }
        return {};
    };
    const bool follows_default = requested_device == "default";
    const auto selection = follows_default ? default_output() : requested_device;
    const auto current = [&] {
        return intent == playback_intent_revision_ && generation == document_generation_ &&
            (!follows_default || default_output() == selection);
    };

    audio::CueId cue_id;
    const auto reject = [&](std::string error) -> DiagnosticCueResult {
        if (lifecycle_lock.owns_lock()) lifecycle_lock.unlock();
        auto retiring = owned_file.empty() ? nullptr : engine_.find_cue(cue_id);
        if (!cue_id.empty()) engine_.unload_cue(cue_id);
        remove_owned_diagnostic_file(std::move(retiring), std::move(owned_file));
        return {{}, std::move(error)};
    };
    try {
        lifecycle_lock.unlock();
        std::string route_device_name;
        std::string route_key;
        std::optional<audio::DeviceId> required_open_device;
        // Following Program, the diagnostic plays through Main like any cue.
        if (!follows_default) {
            const auto devices = engine_.enumerate_devices();
            const auto selected = detail::resolve_output_device(selection, devices);
            if (!selected) return reject("output_device_id must exactly match an available, unambiguous device; reselect an output device");
            route_device_name = selected->display_name;
            required_open_device = detail::reusable_open_output(*selected);
            route_key = required_open_device ? "opened:" + required_open_device->value : selected->display_name;
        }
        cue_id = engine_.load_cue_no_route(file);
        if (cue_id.empty()) return reject("file could not be decoded");

        const auto cue = engine_.find_cue(cue_id);
        if (!cue) return reject("file could not be decoded");
        cue->set_out_point_seconds(0.0);
        cue->set_loop(true, 0.0);
        if (!cue->prime(2.0, 0.0)) return reject("file could not be primed");

        const auto md = meta::read_metadata(file);
        CueMeta cue_meta;
        cue_meta.id = cue_id;
        cue_meta.display_name = "AV Sync Diagnostic";
        cue_meta.file_path = file;
        cue_meta.artist = md.artist;
        cue_meta.title = md.title;
        cue_meta.duration_seconds = static_cast<double>(md.duration.count()) / 1000.0;

        lifecycle_lock.lock();
        if (!current()) return reject("diagnostic setup was canceled");
        const auto mixer = follows_default
            ? ensure_program_main(lifecycle_lock, current)
            : ensure_device_routing_impl(route_key, route_device_name, required_open_device, &lifecycle_lock);
        if (!current()) return reject("diagnostic setup was canceled");
        if (mixer.empty()) return reject("output device '" +
            (!follows_default ? route_device_name : selection.empty() ? std::string{"System Default"} : selection) +
            "' could not be routed");
        route_cue_to_mixer(cue_id, mixer);
        {
            std::lock_guard lock{mutex_};
            cues_.emplace(cue_id.value, std::move(cue_meta));
            diagnostic_cues_.emplace(cue_id.value, std::move(owned_file));
        }
        return {cue_id, {}};
    } catch (const std::exception& e) {
        return reject(e.what());
    } catch (...) {
        return reject("diagnostic cue setup failed");
    }
}

void ProjectState::remove_cue(const audio::CueId& id) {
    std::filesystem::path owned_file;
    {
        std::lock_guard lock{mutex_};
        // Project item cues remain shared and cannot be removed through the
        // legacy cue endpoint.
        for (const auto& [_, cue_id] : item_uuid_to_cue_) {
            if (cue_id.value == id.value) return;
        }
        const auto diagnostic = diagnostic_cues_.find(id.value);
        if (diagnostic != diagnostic_cues_.end()) {
            owned_file = std::move(diagnostic->second);
            diagnostic_cues_.erase(diagnostic);
        }
    }

    auto retiring = engine_.find_cue(id);
    engine_.unload_cue(id);
    {
        std::lock_guard lock{mutex_};
        cues_.erase(id.value);
    }
    remove_owned_diagnostic_file(std::move(retiring), std::move(owned_file));
}

void ProjectState::clear_diagnostic_cues() noexcept {
    decltype(diagnostic_cues_) diagnostics;
    {
        std::lock_guard lock{mutex_};
        diagnostic_cues_.swap(diagnostics);
        for (const auto& [id, _] : diagnostics) cues_.erase(id);
    }

    for (const auto& [id, owned_file] : diagnostics) {
        std::shared_ptr<audio::PlaybackItem> retiring;
        try {
            const audio::CueId cue_id{id};
            retiring = engine_.find_cue(cue_id);
            engine_.stop(cue_id);
            engine_.unload_cue(cue_id);
        } catch (...) {
            Logger::warn("Failed to unload diagnostic cue '{}' during cleanup", id);
        }
        remove_owned_diagnostic_file(std::move(retiring), owned_file);
    }
}
void ProjectState::rename_cue(const audio::CueId& id, std::string new_name) {
    std::lock_guard lock{mutex_};
    auto it = cues_.find(id.value);
    if (it == cues_.end()) return;
    it->second.display_name = std::move(new_name);
}

void ProjectState::set_cue_gain_db(const audio::CueId& id, float db) {
    if (auto item = engine_.find_cue(id)) item->set_gain_db(db);
    std::lock_guard lock{mutex_};
    auto it = cues_.find(id.value);
    if (it != cues_.end()) it->second.gain_db = db;
}

void ProjectState::set_cue_fade_in(const audio::CueId& id, std::chrono::milliseconds d) {
    if (auto item = engine_.find_cue(id)) item->set_fade_in(d);
    std::lock_guard lock{mutex_};
    auto it = cues_.find(id.value);
    if (it != cues_.end()) it->second.fade_in_ms = d;
}

void ProjectState::set_cue_fade_out(const audio::CueId& id, std::chrono::milliseconds d) {
    if (auto item = engine_.find_cue(id)) item->set_fade_out(d);
    std::lock_guard lock{mutex_};
    auto it = cues_.find(id.value);
    if (it != cues_.end()) it->second.fade_out_ms = d;
}

void ProjectState::set_cue_ltc(const audio::CueId& id, bool enabled, int fps_index,
                                std::chrono::nanoseconds offset) {
    const auto item = engine_.find_cue(id);
    std::unique_lock<std::mutex> ownership;
    if (item) {
        ownership = std::unique_lock{item->preparation_mutex()};
        item->set_ltc_enabled(enabled);
        item->set_ltc_frame_rate(fps_index_to_rate(fps_index));
        item->set_ltc_offset(offset);
    }
    std::lock_guard lock{mutex_};
    auto it = cues_.find(id.value);
    if (it == cues_.end()) return;
    it->second.ltc_enabled = enabled;
    it->second.ltc_frame_rate_index = fps_index;
    it->second.ltc_offset_ns = offset;
}

// ---------------------------------------------------------------------------
// LTC device routing — called from outside the mutex so ensure_device_routing
// (which acquires the mutex itself) can safely do its work.
// ---------------------------------------------------------------------------
void ProjectState::apply_ltc_device_routing(
    const audio::CueId& only, std::unique_lock<std::recursive_mutex>* playback_lock,
    std::optional<audio::MixerChannelId> prepared) {
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_, std::defer_lock};
    if (!playback_lock) lifecycle_lock.lock();
    const auto intent = playback_intent_revision_;
    const auto generation = document_generation_;
    const auto selected_device = [&]() -> std::string {
        const auto settings = document_.find("settings");
        if (settings != document_.end() && settings->is_object()) {
            const auto device = settings->find("ltcDevice");
            if (device != settings->end() && device->is_string()) return device->get<std::string>();
        }
        return {};
    };
    // 1. Under a brief lock, gather: the configured LTC device name and the
    //    list of LTC-enabled cues with their LTC channel index.
    std::string ltc_device;
    std::vector<std::pair<audio::CueId, audio::ChannelIndex>> ltc_routes;
    {
        std::lock_guard lock{mutex_};
        ltc_device = selected_device();
        const auto collect = [&](const audio::CueId& cue_id) {
            auto pi = engine_.find_cue(cue_id);
            if (!pi || !pi->ltc_enabled()) return;
            // The LTC synthetic channel is always the last source channel.
            const auto ltc_ch = static_cast<audio::ChannelIndex>(
                pi->file_channel_count());
            ltc_routes.push_back({cue_id, ltc_ch});
        };
        if (only.empty()) {
            for (const auto& [_, cue_id] : item_uuid_to_cue_) collect(cue_id);
        } else {
            collect(only);
        }
    }

    if (ltc_routes.empty()) return;

    // 2. An edit can still hold the project and preparation locks here. Only
    // reuse a ready mixer inline and let the routing worker open a cold device.
    const auto ltc_mixer = prepared ? *prepared : ltc_device.empty() ? audio::MixerChannelId{}
        : ensure_device_routing(ltc_device, playback_lock);
    if (playback_lock) {
        if (intent != playback_intent_revision_ || generation != document_generation_) return;
        std::lock_guard lock{mutex_};
        if (ltc_device != selected_device()) return;
    }
    if (!ltc_device.empty() && ltc_mixer.empty()) {
        if (!playback_lock)
            queue_loaded_routing(generation, /*apply_program=*/false, /*apply_main=*/false);
        else
            (void)reject_output_selection(ltc_device, only.empty() ? std::string{} : cue_to_item_uuid(only).value_or(""));
        return;
    }

    // 3. Route each LTC channel to the LTC device mixer (engine ops; no mutex
    //    needed — the engine has its own independent synchronisation).
    for (const auto& [cue_id, ltc_ch] : ltc_routes) {
        if (const auto cue = engine_.find_cue(cue_id); cue && cue->ltc_enabled())
            engine_.set_item_source_mixer(cue_id, ltc_ch, ltc_mixer);
    }
}

// ---------------------------------------------------------------------------
// Program output — Program has one audio path, Main (masters 0/1), on the
// output chosen in Settings or, with none chosen, the system default. Moving
// Main moves every cue on it at once, so a playing cue keeps its sends; cues
// with no route yet are put on Main. Cues with their own output keep theirs.
// ---------------------------------------------------------------------------
void ProjectState::apply_program_output(
    std::unique_lock<std::recursive_mutex>& playback_lock, const audio::DeviceId& prepared) {
    const auto selection = program_output_selection();
    const auto intent = playback_intent_revision_;
    const auto generation = document_generation_;
    const auto current = [&] {
        return intent == playback_intent_revision_ && generation == document_generation_ &&
            program_output_selection() == selection;
    };
    const auto mixer = prepared.empty() ? ensure_program_main(playback_lock, current, true)
                                        : bind_program_main(prepared, selection, true);
    if (!mixer.empty() || !current()) return;
    (void)reject_output_selection(selection.empty() ? std::string{"System Default"} : selection);
}

// ---------------------------------------------------------------------------
// Preview device change — tear down any active preview so the next call to
// start_preview() opens a fresh connection to the newly selected device.
// ---------------------------------------------------------------------------
void ProjectState::apply_preview_device_change(std::unique_lock<std::recursive_mutex>& lifecycle_lock) {
    ++preview_intent_revision_;
    audio::CueId prev_cue;
    {
        std::lock_guard lock{mutex_};
        prev_cue = preview_cue_;
        preview_cue_ = audio::CueId{};
        preview_item_uuid_.clear();
        ++preview_state_revision_;
        preview_device_name_.clear();
    }
    if (!prev_cue.empty()) {
        lifecycle_lock.unlock();
        engine_.stop(prev_cue);
        engine_.unload_cue(prev_cue);
        lifecycle_lock.lock();
    }
}

// ---------------------------------------------------------------------------
// Introspection
// ---------------------------------------------------------------------------
std::vector<CueMeta> ProjectState::list_cues() const {
    std::lock_guard lock{mutex_};
    std::vector<CueMeta> out;
    out.reserve(cues_.size());
    for (auto& [_, c] : cues_) out.push_back(c);
    return out;
}

std::optional<CueMeta> ProjectState::find_cue(const audio::CueId& id) const {
    std::lock_guard lock{mutex_};
    auto it = cues_.find(id.value);
    if (it == cues_.end()) return std::nullopt;
    return it->second;
}

std::vector<MixerChannelMeta> ProjectState::list_mixer_channels() const {
    std::lock_guard lock{mutex_};
    std::vector<MixerChannelMeta> out;
    out.reserve(mixers_.size());
    for (auto& [_, m] : mixers_) out.push_back(m);
    return out;
}

std::filesystem::path ProjectState::media_root() const {
    std::lock_guard lock{mutex_};
    return media_root_;
}

void ProjectState::set_media_root(std::filesystem::path p) {
    std::lock_guard lock{mutex_};
    media_root_ = std::move(p);
}

void ProjectState::update_media_root_from_folder_locked() {
    // The project folder is the single source of truth for where media lives.
    // Anchoring media_root_ to "<folderPath>/media" is what makes uploads and
    // server-side copies land inside the project folder (portable) instead of
    // the server's working directory — the old default that left imports
    // stranded where playback couldn't find them (PLAY: ?).
    const std::string folder = document_.value("folderPath", std::string{});
    if (folder.empty()) return;
    media_root_ = util::utf8_to_path(folder) / "media";
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------
json ProjectState::to_json() const {
    std::lock_guard lock{mutex_};
    json j;
    j["schema_version"] = 2;
    j["project_name"]   = project_name_;
    j["media_root"]     = util::path_to_utf8(media_root_);

    json cues_arr = json::array();
    for (auto& [_, c] : cues_) cues_arr.push_back(c);
    j["cues"] = std::move(cues_arr);

    json mixers_arr = json::array();
    for (auto& [_, m] : mixers_) mixers_arr.push_back(m);
    j["mixer_channels"] = std::move(mixers_arr);

    j["item_routes"]    = item_routes_;
    j["mixer_routes"]   = mixer_routes_;
    j["master_assignments"] = master_assignments_;
    return j;
}

// What the engine adds when it sends the show out (engine cue ids, derived
// level targets, a status block) and save metadata are not the show's content.
void ProjectState::strip_non_content(json& document) {
    const std::function<void(json&)> strip_items = [&](json& items) {
        if (!items.is_array()) return;
        for (auto& item : items) {
            if (!item.is_object()) continue;
            item.erase("cueId");
            if (item.contains("children")) strip_items(item["children"]);
        }
    };
    if (!document.is_object()) return;
    for (const char* key : {"lastModified", "folderPath", "server"}) document.erase(key);
    if (document.contains("settings") && document["settings"].is_object())
        document["settings"].erase("outputTargetLevels");
    if (document.contains("items")) strip_items(document["items"]);
    if (document.contains("quickPlayItems")) strip_items(document["quickPlayItems"]);
}

std::size_t ProjectState::content_fingerprint(const json& document) {
    json content = document;
    strip_non_content(content);
    return std::hash<std::string>{}(content.dump());
}

bool ProjectState::save(const std::filesystem::path& requested_path,
                        const json* replacement,
                        std::filesystem::path* published_path,
                        const std::string& expected_session) {
    if (published_path) published_path->clear();
    std::uint64_t open_revision;
    {
        std::lock_guard lock{mutex_};
        open_revision = project_open_revision_;
    }
    std::lock_guard save_lock{save_mutex_};
    auto operation_lock = lock_project_session(expected_session);
    if (!operation_lock.owns_lock()) return false;
    std::filesystem::path path = requested_path;
    std::string session;
    {
        std::lock_guard lock{mutex_};
        if (project_open_revision_ != open_revision) return false;
        session = project_session_id_;
        if (path.empty()) path = project_file_path_;
    }
    if (!project_file::is_native_project(path)) {
        Logger::error("ProjectState::save: project path must use .dwcue: '{}'",
                      util::path_to_utf8(path));
        return false;
    }
    // Autosave sends the whole show after its queued edits, which already
    // reached the engine. When it matches, write the file and keep the show
    // as it is: a rebuild touches every cue, playing ones included, and holds
    // each cue's preparation while a GO could be refused.
    if (replacement) {
        project_file::PreparedDocument incoming;
        std::string ignored;
        if (project_file::prepare_client_document(*replacement, std::nullopt, incoming, ignored)) {
            json current;
            {
                std::lock_guard lock{mutex_};
                current = document_;
            }
            strip_non_content(incoming.document);
            strip_non_content(current);
            if (incoming.document == current) replacement = nullptr;
        }
    }
    if (replacement && !replace_full_document(*replacement, /*new_session=*/false)) return false;
    try {
        json doc;
        {
            std::lock_guard lock{mutex_};
            doc = document_;
            doc["lastModified"] = now_iso();
            doc["folderPath"] = util::path_to_utf8(path.parent_path());
        }
        operation_lock.unlock();
        const auto written_content = content_fingerprint(doc);
        relativize_media_paths(doc);
        std::filesystem::path tmp = path;
        tmp += ".tmp";
        {
            std::ofstream f{tmp, std::ios::binary | std::ios::trunc};
            if (!f) {
                Logger::error("ProjectState::save: cannot open '{}' for writing",
                              util::path_to_utf8(tmp));
                return false;
            }
            f << doc.dump(2);
            f.flush();
            f.close();
            if (!f.good()) {
                Logger::error("ProjectState::save: failed writing '{}' — previous file left untouched",
                              util::path_to_utf8(tmp));
                std::error_code rm_ec;
                std::filesystem::remove(tmp, rm_ec);
                return false;
            }
        }
        std::error_code ec;
        operation_lock = lock_project_session(session);
        if (!operation_lock.owns_lock()) {
            std::filesystem::remove(tmp, ec);
            return false;
        }
        // Rename may itself wait on storage. The admitted write owns only its captured path.
        operation_lock.unlock();
        // The new document is complete in `tmp`; keep a copy of the file it is
        // about to replace. Runs under save_mutex_ with no project lock held.
        backup_show_file_before_overwrite(path, open_revision);
        if (!util::flush_file_to_disk(tmp, ec)) {
            Logger::error("ProjectState::save: could not flush '{}' to disk: {} — previous file left untouched",
                          util::path_to_utf8(tmp), ec.message());
            std::error_code rm_ec;
            std::filesystem::remove(tmp, rm_ec);
            return false;
        }
        if (!util::replace_file_atomically(tmp, path, ec)) {
            Logger::error("ProjectState::save: rename '{}' -> '{}' failed: {} — previous file left untouched",
                          util::path_to_utf8(tmp), util::path_to_utf8(path), ec.message());
            std::error_code rm_ec;
            std::filesystem::remove(tmp, rm_ec);
            return false;
        }
        util::flush_directory_entry(path);
        {
            operation_lock = lock_project_session(session);
            if (operation_lock.owns_lock()) {
                std::lock_guard lock{mutex_};
                if (project_file_path_ != path) project_session_id_ = engine_.new_cue_id().value;
                project_file_path_ = path;
                document_["folderPath"] = util::path_to_utf8(path.parent_path());
                pending_repair_info_ = {};
                saved_content_fingerprint_ = written_content;
                update_media_root_from_folder_locked();
            }
        }
        if (published_path) *published_path = path;
        return true;
    } catch (const std::exception& ex) {
        Logger::error("ProjectState::save failed: {}", ex.what());
        return false;
    }
}

// ---------------------------------------------------------------------------
// Automatic show-file backups (naming, rules and file work: show_backups.cpp)
// ---------------------------------------------------------------------------
namespace {
std::optional<std::string> read_file_bytes(const std::filesystem::path& path) {
    std::ifstream input{path, std::ios::binary};
    if (!input) return std::nullopt;
    std::string bytes{std::istreambuf_iterator<char>{input}, std::istreambuf_iterator<char>{}};
    if (input.bad()) return std::nullopt;
    return bytes;
}

// Same publication as save(): complete sibling file, then atomic replace.
bool write_file_atomically(const std::filesystem::path& path, const std::string& bytes,
                           std::string& error) {
    std::filesystem::path tmp = path;
    tmp += ".tmp";
    {
        std::ofstream output{tmp, std::ios::binary | std::ios::trunc};
        if (output) output.write(bytes.data(), static_cast<std::streamsize>(bytes.size()));
        output.flush();
        output.close();
        if (!output.good()) {
            std::error_code remove_error;
            std::filesystem::remove(tmp, remove_error);
            error = "cannot write '" + util::path_to_utf8(tmp) + "'";
            return false;
        }
    }
    std::error_code ec;
    // On the disk before it replaces the show file, as a save is.
    if (!util::flush_file_to_disk(tmp, ec) || !util::replace_file_atomically(tmp, path, ec)) {
        std::error_code remove_error;
        std::filesystem::remove(tmp, remove_error);
        error = ec.message();
        return false;
    }
    util::flush_directory_entry(path);
    return true;
}

} // namespace

void ProjectState::backup_show_file_before_overwrite(const std::filesystem::path& path,
                                                     std::uint64_t open_revision) noexcept {
    try {
        const bool baseline_kept = backup_baseline_known_ &&
            backup_baseline_revision_ == open_revision && backup_baseline_path_ == path;
        show_backups::BackupTiming timing;
        timing.first_save_since_open = !baseline_kept;
        if (baseline_kept && last_show_backup_at_) {
            timing.seconds_since_last_made = std::chrono::duration_cast<std::chrono::seconds>(
                std::chrono::steady_clock::now() - *last_show_backup_at_).count();
        }
        const auto backup = show_backups::backup_before_overwrite(path, timing);
        using Outcome = show_backups::BackupOutcome;
        if (backup.outcome == Outcome::Failed) {
            // The save goes ahead; the next one tries the backup again. The
            // same failure is reported once per interval, not once per autosave.
            const auto now = std::chrono::steady_clock::now();
            std::string failure = "'" + util::path_to_utf8(path) + "': " + backup.detail;
            if (failure != last_show_backup_failure_ || !last_show_backup_failure_at_ ||
                now - *last_show_backup_failure_at_ >=
                    std::chrono::seconds{show_backups::kMinBackupIntervalSeconds}) {
                Logger::warn("Show backup: skipped for {}", failure);
                last_show_backup_failure_ = std::move(failure);
                last_show_backup_failure_at_ = now;
            }
            return;
        }
        last_show_backup_failure_.clear();
        last_show_backup_failure_at_.reset();
        if (backup.outcome == Outcome::Created) {
            Logger::info("Show backup saved: {}", backup.name);
            if (!backup.detail.empty()) Logger::warn("Show backup: {}", backup.detail);
        }
        if (!baseline_kept || backup.outcome == Outcome::Created)
            last_show_backup_at_.reset();
        if (backup.outcome == Outcome::Created)
            last_show_backup_at_ = std::chrono::steady_clock::now();
        backup_baseline_known_ = true;
        backup_baseline_revision_ = open_revision;
        backup_baseline_path_ = path;
    } catch (const std::exception& ex) {
        Logger::warn("Show backup: skipped (exception: {})", ex.what());
    } catch (...) {
        Logger::warn("Show backup: skipped (unknown exception)");
    }
}

std::vector<show_backups::BackupEntry> ProjectState::list_show_backups() const {
    return show_backups::list_backups(project_file_path());
}

bool ProjectState::playback_active(bool include_preview) {
    std::vector<audio::CueId> cues;
    {
        std::lock_guard lock{mutex_};
        cues.reserve(cues_.size() + item_uuid_to_cue_.size() + 1);
        for (const auto& [_, cue] : cues_) cues.push_back(cue.id);
        for (const auto& [_, id] : item_uuid_to_cue_) cues.push_back(id);
        if (include_preview && !preview_cue_.empty()) cues.push_back(preview_cue_);
    }
    {
        // Covers a pass whose item mapping has already moved on to a replay.
        std::lock_guard slock{sequencer_mutex_};
        for (const auto& item : sequenced_items_) cues.push_back(item.cue_id);
    }
    for (const auto& id : cues) {
        const auto cue = engine_.find_cue(id);
        if (cue && cue->stats().transport != audio::TransportState::Stopped) return true;
    }
    return false;
}

std::string ProjectState::restore_blocker() {
    if (playback_active(/*include_preview=*/false))
        return "A cue is playing. Stop playback before restoring a backup.";
    if (playback_active(/*include_preview=*/true))
        return "A preview is playing. Stop it before restoring a backup.";
    bool loading = loading_audio_.load(std::memory_order_acquire);
    if (!loading) {
        std::lock_guard qlock{loader_mutex_};
        loading = !pending_load_uuids_.empty();
    }
    if (loading)
        return "Audio is still loading. Restore the backup when the show has finished loading.";
    return {};
}

ProjectState::RestoreBackupResult ProjectState::restore_show_backup(
    const std::string& backup_name, const std::string& expected_session) {
    using Status = RestoreBackupStatus;
    RestoreBackupResult result;
    const auto refuse = [&](Status status, std::string message) {
        result.status = status;
        result.message = std::move(message);
        return result;
    };
    try {
        // A restore is one more write of the show file: take its turn in the
        // save order, so no save can land between the copy and the reload.
        std::lock_guard save_lock{save_mutex_};
        std::filesystem::path path;
        std::string session;
        {
            auto operation_lock = lock_project_session(expected_session);
            if (!operation_lock.owns_lock())
                return refuse(Status::SessionChanged, "project session changed; reload before restoring a backup");
            std::lock_guard lock{mutex_};
            path = project_file_path_;
            session = project_session_id_;
        }
        if (path.empty() || !project_file::is_native_project(path))
            return refuse(Status::InvalidName, "No saved show is open, so there is no backup to restore.");

        // The client's text is only ever compared with names read from the
        // show's own Backups folder; it is never turned into a path.
        std::filesystem::path backup_file;
        if (show_backups::parse_backup_file_name(backup_name)) {
            for (const auto& entry : show_backups::list_backups(path)) {
                if (entry.name == backup_name) backup_file = entry.path;
            }
        }
        if (backup_file.empty())
            return refuse(Status::InvalidName, "That is not one of this show's backups. Refresh the list and choose again.");

        if (auto blocker = restore_blocker(); !blocker.empty())
            return refuse(Status::Busy, std::move(blocker));

        // Prove the backup opens as a show before anything is touched.
        const auto backup_bytes = read_file_bytes(backup_file);
        bool valid = backup_bytes.has_value();
        if (valid) {
            try {
                const json document = json::parse(*backup_bytes);
                valid = is_supported_show_document(document);
                if (valid && project_file::is_client_document(document)) {
                    project_file::PreparedDocument prepared;
                    std::string preparation_error;
                    valid = project_file::prepare_client_document(
                        document, path.parent_path(), prepared, preparation_error);
                }
            } catch (const std::exception&) {
                valid = false;
            }
        }
        if (!valid) {
            Logger::warn("Show backup: '{}' cannot be read as a show; restore refused", backup_name);
            return refuse(Status::InvalidBackup, "That backup cannot be read as a show. Nothing was changed.");
        }

        // Edits the engine holds that are not on disk yet go into the show file
        // first, so the copy kept for undo has them: a restore never loses
        // unsaved work.
        {
            json unsaved;
            {
                std::lock_guard lock{mutex_};
                if (content_fingerprint(document_) != saved_content_fingerprint_) {
                    unsaved = document_;
                    unsaved["lastModified"] = now_iso();
                    unsaved["folderPath"] = util::path_to_utf8(path.parent_path());
                }
            }
            if (!unsaved.is_null()) {
                const auto written_content = content_fingerprint(unsaved);
                relativize_media_paths(unsaved);
                std::string unsaved_error;
                if (!write_file_atomically(path, unsaved.dump(2), unsaved_error)) {
                    Logger::warn("Show backup: restore of '{}' refused, unsaved changes could not be kept: {}",
                                 backup_name, unsaved_error);
                    return refuse(Status::Failed,
                        "The show's unsaved changes could not be kept first, so nothing was changed.");
                }
                std::lock_guard lock{mutex_};
                saved_content_fingerprint_ = written_content;
            }
        }

        // Keep the file as it is now, whatever was backed up recently, so the
        // restore itself can be undone. Without that copy the restore stops.
        std::error_code ec;
        std::optional<std::string> previous_bytes;
        if (std::filesystem::is_regular_file(std::filesystem::status(path, ec))) {
            show_backups::BackupTiming timing;
            timing.force = true;
            const auto undo = show_backups::backup_before_overwrite(path, timing);
            using Outcome = show_backups::BackupOutcome;
            if (undo.outcome == Outcome::Created) {
                Logger::info("Show backup saved before restore: {}", undo.name);
                if (!undo.detail.empty()) Logger::warn("Show backup: {}", undo.detail);
            }
            if (undo.outcome != Outcome::Created && undo.outcome != Outcome::SkippedIdentical) {
                Logger::warn("Show backup: restore of '{}' refused, the current show could not be backed up: {}",
                             backup_name, undo.detail);
                return refuse(Status::Failed, "The current show could not be backed up first, so nothing was changed.");
            }
            result.undo_backup = undo.name;
            previous_bytes = read_file_bytes(path);
            if (!previous_bytes)
                return refuse(Status::Failed, "The current show file could not be read, so nothing was changed.");
        }

        std::string write_error;
        if (!write_file_atomically(path, *backup_bytes, write_error)) {
            Logger::error("Show backup: could not write '{}' while restoring '{}': {}",
                          util::path_to_utf8(path), backup_name, write_error);
            return refuse(Status::Failed, "The show file could not be replaced. Nothing was changed.");
        }

        // Reload exactly as Open does. If a cue started or the show changed in
        // the meantime, put the file back: a refused restore changes nothing.
        json header;
        if (!load(path, std::chrono::steady_clock::time_point::max(), session, &header,
                  /*require_idle=*/true)) {
            std::string rollback_error;
            bool rolled_back = false;
            if (previous_bytes) {
                rolled_back = write_file_atomically(path, *previous_bytes, rollback_error);
            } else {
                std::error_code remove_error;
                std::filesystem::remove(path, remove_error);
                rolled_back = !remove_error;
                rollback_error = remove_error.message();
            }
            if (!rolled_back) {
                Logger::error("Show backup: restore of '{}' was refused and '{}' could not be put back: {}. "
                              "Its previous contents are in backup '{}'.",
                              backup_name, util::path_to_utf8(path), rollback_error, result.undo_backup);
            }
            if (auto blocker = restore_blocker(); !blocker.empty())
                return refuse(Status::Busy, std::move(blocker));
            if (project_session_id() != session)
                return refuse(Status::SessionChanged, "project session changed before the backup could be restored");
            Logger::error("Show backup: '{}' was restored to disk but could not be opened", backup_name);
            return refuse(Status::Failed, "The backup could not be opened. Nothing was changed.");
        }

        // The restored file equals a backup that is still kept, and the undo
        // copy was made a moment ago: the next save follows the normal interval.
        std::uint64_t open_revision;
        {
            std::lock_guard lock{mutex_};
            open_revision = project_open_revision_;
        }
        backup_baseline_known_ = true;
        backup_baseline_revision_ = open_revision;
        backup_baseline_path_ = path;
        last_show_backup_at_ = std::chrono::steady_clock::now();

        Logger::info("Show backup restored: {}", backup_name);
        result.status = Status::Restored;
        result.header = std::move(header);
        return result;
    } catch (const std::exception& ex) {
        Logger::error("ProjectState::restore_show_backup failed: {}", ex.what());
        return refuse(Status::Failed, "The backup could not be restored.");
    }
}

// ---------------------------------------------------------------------------
// Full-document accessors
// ---------------------------------------------------------------------------
namespace {
// Walk an items array (or a group's children) and decorate each audio
// item with its engine cueId. Recurses into groups. Caller holds the
// project mutex.
void annotate_items_with_cue_ids(
    json& arr,
    const std::unordered_map<std::string, audio::CueId>& item_uuid_to_cue) {
    if (!arr.is_array()) return;
    for (auto& it : arr) {
        if (!it.is_object()) continue;
        const std::string uuid = it.value("uuid", std::string{});
        if (it.value("type", std::string{}) == "audio") {
            auto found = item_uuid_to_cue.find(uuid);
            if (found != item_uuid_to_cue.end()) {
                it["cueId"] = found->second.value;
            }
        } else if (it.value("type", std::string{}) == "group" &&
                   it.contains("children")) {
            annotate_items_with_cue_ids(it["children"], item_uuid_to_cue);
        }
    }
}
} // namespace

json ProjectState::full_document() const {
    std::lock_guard lock{mutex_};
    json out = document_;
    if (out.contains("items"))         annotate_items_with_cue_ids(out["items"],         item_uuid_to_cue_);
    if (out.contains("quickPlayItems")) annotate_items_with_cue_ids(out["quickPlayItems"], item_uuid_to_cue_);
    // Inject computed output-target levels so the client never needs to
    // hardcode platform loudness values.
    if (!out.contains("settings") || !out["settings"].is_object())
        out["settings"] = json::object();
    out["settings"]["outputTargetLevels"] = compute_output_target_levels(out["settings"]);

    // Attach a minimal "server" block so the client can read project file
    // path, available engine cues, etc. without a separate fetch.
    out["server"] = json{
        {"projectFilePath", util::path_to_utf8(project_file_path_)},
        {"projectSessionId", project_session_id_},
        {"mediaRoot",       util::path_to_utf8(media_root_)},
        {"audioLoading",    loading_audio_.load(std::memory_order_acquire)},
        {"audioLoaded",     load_progress_loaded_.load(std::memory_order_acquire)},
        {"audioTotal",      load_progress_total_.load(std::memory_order_acquire)},
        {"audioReadiness",  audio_readiness_locked()},
    };
    return out;
}

json ProjectState::audio_readiness_locked() const {
    std::vector<std::string> uuids;
    uuids.reserve(audio_load_failures_.size());
    for (const auto& [uuid, _] : audio_load_failures_) uuids.push_back(uuid);
    std::sort(uuids.begin(), uuids.end());

    json failures = json::array();
    for (const auto& uuid : uuids) {
        const auto& failure = audio_load_failures_.at(uuid);
        failures.push_back(json{
            {"itemUuid", uuid},
            {"code",     failure.code},
            {"path",     failure.path},
        });
    }
    json file_revisions = json::object();
    for (const auto& [uuid, id] : item_uuid_to_cue_) {
        const auto item = engine_.find_cue(id);
        if (item) {
            const auto revision = item->source_revision();
            if (!revision.empty()) file_revisions[uuid] = revision;
        }
        if (item && item->source_changed() && !audio_load_failures_.contains(uuid))
            failures.push_back(json{{"itemUuid", uuid}, {"code", "media_changed"},
                                   {"path", util::path_to_utf8(item->desc().file_path)}});
    }

    std::size_t pending_count = 0;
    {
        std::lock_guard qlock{loader_mutex_};
        pending_count = pending_load_uuids_.size();
    }
    const bool loading =
        loading_audio_.load(std::memory_order_acquire) || pending_count > 0;
    return json{
        {"ready",       !loading && failures.empty()},
        {"loading",     loading},
        {"loaded",      load_progress_loaded_.load(std::memory_order_acquire)},
        {"total",       load_progress_total_.load(std::memory_order_acquire)},
        {"pendingCount", pending_count},
        {"failedCount", failures.size()},
        {"failures",    std::move(failures)},
        {"fileRevisions", std::move(file_revisions)},
    };
}

json ProjectState::audio_readiness() const {
    std::lock_guard lock{mutex_};
    return audio_readiness_locked();
}

json ProjectState::header_document() const {
    json content;
    std::size_t saved_content = 0;
    json header = [&] {
    std::lock_guard lock{mutex_};
    content = document_;
    saved_content = saved_content_fingerprint_;
    // QuickPlay items carry waveform data is already lazy, but the array
    // itself is small relative to the full playlist. We DO include it
    // because the QuickPlay slots reference these items and the workspace
    // can't paint QuickPlay buttons without them.
    json quick_play_items = document_.value("quickPlayItems", json::array());
    annotate_items_with_cue_ids(quick_play_items, item_uuid_to_cue_);

    const auto& items = document_.value("items", json::array());
    const std::size_t item_count = items.is_array() ? items.size() : 0;

    // Inject computed output-target levels into the settings copy we send to the
    // client so it never has to hardcode platform loudness standards.
    json settings_out = document_.value("settings", json::object());
    settings_out["outputTargetLevels"] = compute_output_target_levels(settings_out);

    return json{
        {"name",         document_.value("name", "")},
        {"version",      document_.value("version", "")},
        {"folderPath",   document_.value("folderPath", "")},
        {"createdAt",    document_.value("createdAt", "")},
        {"lastModified", read_last_modified(document_)},
        {"theme",        document_.value("theme",         json::object())},
        {"settings",     std::move(settings_out)},
        {"quickPlaySlots", document_.value("quickPlaySlots", json::array())},
        {"quickPlaySlotKeys", document_.value("quickPlaySlotKeys", json::object())},
        {"playbackKeys", document_.value("playbackKeys",  json::object())},
        {"quickPlayItems", std::move(quick_play_items)},
        {"itemCount",    item_count},
        {"needsRepair", pending_repair_info_.repaired},
        {"repairIssues", pending_repair_info_.issues},
        // "Open" means a real project landed — either it has items or it
        // was loaded/saved from disk. A fresh server has a default name
        // "Untitled" but no file path and no items, so the welcome screen
        // should still show New/Open.
        {"hasOpenProject", item_count > 0 ||
                           !project_file_path_.empty()},
        {"server", json{
            {"projectFilePath", util::path_to_utf8(project_file_path_)},
            {"projectSessionId", project_session_id_},
            {"mediaRoot",       util::path_to_utf8(media_root_)},
            {"audioLoading",    loading_audio_.load(std::memory_order_acquire)},
            {"audioLoaded",     load_progress_loaded_.load(std::memory_order_acquire)},
            {"audioTotal",      load_progress_total_.load(std::memory_order_acquire)},
            {"audioReadiness",  audio_readiness_locked()},
        }},
    };
    }();
    // Edited since it was opened or last written to disk. Serialising a large
    // show is done with the lock released, so a GO is not held up behind it.
    strip_non_content(content);
    header["unsavedChanges"] = std::hash<std::string>{}(content.dump()) != saved_content;
    return header;
}

json ProjectState::items_page(std::size_t offset, std::size_t limit) const {
    std::lock_guard lock{mutex_};
    const auto& items = document_.value("items", json::array());
    const std::size_t total = items.is_array() ? items.size() : 0;
    if (offset > total) offset = total;
    const std::size_t end = (limit > total - offset) ? total : offset + limit;

    json page = json::array();
    if (items.is_array()) {
        for (std::size_t i = offset; i < end; ++i) {
            page.push_back(items[i]);
        }
    }
    annotate_items_with_cue_ids(page, item_uuid_to_cue_);

    return json{
        {"offset", offset},
        {"limit",  limit},
        {"total",  total},
        {"items",  std::move(page)},
    };
}

bool ProjectState::replace_full_document(const json& doc, bool new_session) {
    project_file::PreparedDocument prepared;
    std::string error;
    if (!project_file::prepare_client_document(doc, std::nullopt, prepared, error)) {
        Logger::error("ProjectState::replace_full_document: {}", error);
        return false;
    }
    json migrated = std::move(prepared.document);
    if (prepared.quick_play_migrated)
        Logger::info("ProjectState: migrated legacy slot data to independent QuickPlays.");
    std::lock_guard operation_lock{project_operation_mutex_};
    {
    std::scoped_lock preparation_lock{playback_preparation_mutex_, preview_preparation_mutex_};
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    if (new_session) ++playback_intent_revision_;
    std::unordered_set<std::string> invalidated_playbacks;
    std::vector<SequencedItem> invalidated_items;
    {
        std::lock_guard lock{mutex_};
        const auto old_media = media_paths_by_uuid(document_);
        const auto new_media = media_paths_by_uuid(migrated);
        for (const auto& [uuid, old_paths] : old_media) {
            const auto replacement = new_media.find(uuid);
            if (replacement != new_media.end() && replacement->second == old_paths) continue;
            if (const auto current = item_uuid_to_cue_.find(uuid); current != item_uuid_to_cue_.end()) {
                const auto cue = engine_.find_cue(current->second);
                if (cue && replacement != new_media.end()) {
                    const auto& path = cue->desc().file_path;
                    const auto& paths = replacement->second;
                    // Keep the current decoder when it can still satisfy the new reference.
                    if (detail::same_media_identity(path, paths.preferred) ||
                        detail::same_media_identity(path, paths.fallback)) continue;
                }
                if (!cue) {
                    cues_.erase(current->second.value);
                    item_uuid_to_cue_.erase(current);
                }
            }
            invalidated_playbacks.insert(uuid);
        }
        document_ = std::move(migrated);
        refresh_group_gains_locked();
        ++document_generation_;
        if (new_session) {
            ++project_open_revision_;
            project_session_id_ = engine_.new_cue_id().value;
            pending_repair_info_ = {prepared.repair.repaired, std::move(prepared.repair.issues)};
            mark_content_saved_locked();
        }
        project_name_ = document_.value("name", std::string{"Untitled"});
        update_media_root_from_folder_locked();
    }
    if (!invalidated_playbacks.empty()) {
        std::lock_guard slock{sequencer_mutex_};
        for (const auto& uuid : invalidated_playbacks)
            playback_generations_.cancel(uuid);
        for (auto it = sequenced_items_.begin();
             it != sequenced_items_.end();) {
            if (!invalidated_playbacks.contains(it->uuid)) {
                ++it;
                continue;
            }
            invalidated_items.push_back(std::move(*it));
            it = sequenced_items_.erase(it);
        }
    }
    for (const auto& item : invalidated_items) release_duck_owners(item);
    }
    // Kick off the engine mirror asynchronously — matches load_from_json's
    // path so the PUT /api/project/document handler doesn't block on cue
    // decode for large projects. start_async_mirror() takes mutex_ itself,
    // so it must run after the lock above is released.
    start_async_mirror();
    return true;
}

std::filesystem::path ProjectState::project_file_path() const {
    std::lock_guard lock{mutex_};
    return project_file_path_;
}
void ProjectState::set_project_file_path(std::filesystem::path p) {
    std::lock_guard operation_lock{project_operation_mutex_};
    std::lock_guard lock{mutex_};
    if (project_file_path_ != p) project_session_id_ = engine_.new_cue_id().value;
    project_file_path_ = std::move(p);
}

std::string ProjectState::project_session_id() const {
    std::lock_guard lock{mutex_};
    return project_session_id_;
}

std::unique_lock<std::recursive_mutex> ProjectState::lock_project_session(const std::string& expected) {
    std::unique_lock operation_lock{project_operation_mutex_};
    std::lock_guard lock{mutex_};
    if (!expected.empty() && expected != project_session_id_) operation_lock.unlock();
    return operation_lock;
}

ProjectState::PlaybackSnapshot ProjectState::current_playback_snapshot() const {
    PlaybackSnapshot snap;
    std::lock_guard lock{mutex_};
    snap.project_file = util::path_to_utf8(project_file_path_);
    for (auto& [uuid, cue_id] : item_uuid_to_cue_) {
        auto pi = engine_.find_cue(cue_id);
        if (!pi) continue;
        const auto st = pi->stats();
        if (st.transport == audio::TransportState::Playing ||
            st.transport == audio::TransportState::FadingIn) {
            snap.item_uuid    = uuid;
            snap.position_sec = st.playhead_seconds;
            break;
        }
    }
    return snap;
}

void ProjectState::publish_crash_resume_state() {
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    const auto snap = current_playback_snapshot();
    update_crash_resume_state(snap.project_file, snap.item_uuid, snap.position_sec);
}

// ---------------------------------------------------------------------------
// Item CRUD — operates on the document_ tree and mirrors audio items to
// the engine.
// ---------------------------------------------------------------------------
audio::CueId ProjectState::add_item(const json& item, const std::string& parent_uuid,
                                    bool quick_play_only) {
    if (!item.is_object()) return {};
    const std::string uuid = item.value("uuid", std::string{});
    if (uuid.empty()) return {};

    audio::CueId result;
    {
        std::lock_guard lock{mutex_};

        // Reject duplicates — the same UUID must not appear twice in the document.
        bool already_exists = false;
        for_each_item(document_, [&](json& it, const std::string&) {
            if (it.value("uuid", std::string{}) == uuid) already_exists = true;
        });
        if (already_exists) {
            Logger::warn("add_item: uuid '{}' already exists, ignoring duplicate", uuid);
            auto it = item_uuid_to_cue_.find(uuid);
            return it != item_uuid_to_cue_.end() ? it->second : audio::CueId{};
        }

        float parent_gain = 1.0f;
        if (quick_play_only) {
            // QuickPlay cue: lives in the separate quickPlayItems array so it
            // is mirrored to the engine (QuickPlay hotkeys can trigger it) without
            // ever appearing in the playlist tree.
            if (!document_.contains("quickPlayItems") ||
                !document_["quickPlayItems"].is_array()) {
                document_["quickPlayItems"] = json::array();
            }
            document_["quickPlayItems"].push_back(item);
        } else if (parent_uuid.empty()) {
            if (!document_.contains("items") || !document_["items"].is_array()) {
                document_["items"] = json::array();
            }
            document_["items"].push_back(item);
        } else {
            // Find the parent group and append.
            bool found = false;
            for_each_item(document_,
                [&](json& it, const std::string& /*parent*/) {
                    if (found) return;
                    if (it.value("uuid", std::string{}) == parent_uuid &&
                        it.value("type", std::string{}) == "group") {
                        if (!it.contains("children") || !it["children"].is_array()) {
                            it["children"] = json::array();
                        }
                        it["children"].push_back(item);
                        parent_gain = group_gain_locked(parent_uuid);
                        found = true;
                    }
                });
            if (!found) {
                Logger::warn("add_item: parent_uuid '{}' not found, appending to root",
                             parent_uuid);
                document_["items"].push_back(item);
            }
        }
        // Queue this import and its children. The mirror owns existing items,
        // and retrying one of them here can put a stalled path ahead of the import.
        json inserted{{"items", json::array({item})}};
        if (!quick_play_only) cache_group_gains_locked(inserted["items"], parent_gain);
        for_each_item(inserted, [&](json& it, const std::string&) {
            if (it.value("type", std::string{}) != "audio") return;
            const std::string u = it.value("uuid", std::string{});
            if (u.empty()) return;
            if (item_uuid_to_cue_.find(u) != item_uuid_to_cue_.end()) return;
            begin_item_load_locked(u, media_paths(it, document_.value("folderPath", std::string{})), it);
        });
        auto it = item_uuid_to_cue_.find(uuid);
        if (it != item_uuid_to_cue_.end()) result = it->second;
    }
    return result;
}

bool ProjectState::update_item(const std::string& uuid, const json& patch_in,
                               std::unique_lock<std::recursive_mutex>* project_lock) {
    if (!patch_in.is_object()) return false;
    if (const auto level = patch_in.find("groupGainDb"); level != patch_in.end()) {
        if (!level->is_number()) return false;
        const auto db = level->get<double>();
        if (!std::isfinite(db) || db < -60.0 || db > 0.0) return false;
    }
    std::unique_lock preparation_lock{playback_preparation_mutex_};
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    json patch = patch_in;
    if (const auto selection = patch.find("deviceOverride"); selection != patch.end()) {
        if (!selection->is_null() && !selection->is_string()) return false;
        if (selection->is_string() && !selection->get_ref<const std::string&>().empty()) {
            const auto devices = engine_.enumerate_devices();
            const auto selected = detail::resolve_output_device(selection->get_ref<const std::string&>(), devices);
            if (!selected || !detail::resolve_output_device(selected->display_name, devices))
                return reject_output_selection(selection->get<std::string>(), uuid);
            const auto item = [&] {
                std::lock_guard lock{mutex_};
                json snapshot;
                for_each_item(document_, [&](json& candidate, const std::string&) {
                    if (candidate.value("uuid", std::string{}) == uuid) snapshot = candidate;
                });
                return snapshot;
            };
            const auto previous = item();
            if (previous.is_null()) return false;
            const auto generation = document_generation_;
            const auto stopped = stop_revision();
            const auto session = project_session_id();
            const auto current = [&] {
                return generation == document_generation_ && stopped == stop_revision() &&
                    session == project_session_id() && item() == previous;
            };
            const auto opened = detail::reusable_open_output(*selected);
            const auto mixer = ensure_device_routing_impl(selected->display_name, selected->display_name,
                opened, nullptr, [&] {
                    return open_output_for_edit(opened ? opened->value : selected->display_name,
                        lifecycle_lock, project_lock, current, &preparation_lock);
                });
            if (!current()) return false;
            if (mixer.empty()) return reject_output_selection(selection->get<std::string>(), uuid);
            *selection = selected->display_name;
        }
    }
    std::shared_ptr<audio::PlaybackItem> edit_owner;
    std::unique_lock<std::mutex> source_ownership;
    const bool native_patch = patch.contains("outPoint") || patch.contains("inPoint") || patch.contains("endBehavior") ||
        patch.contains("ltcEnabled") || patch.contains("ltcFrameRate") || patch.contains("ltcStartTimecode");
    if (native_patch) {
        if (const auto id = item_to_cue_id(uuid)) edit_owner = engine_.find_cue(*id);
        if (edit_owner) {
            source_ownership = std::unique_lock{edit_owner->preparation_mutex(), std::try_to_lock};
            if (!source_ownership.owns_lock()) return false;
        }
    }
    cancel_prepared_follows(uuid);
    std::vector<SequencedItem> media_swap_items;
    bool touched            = false;
    bool media_path_changed = false;
    bool ltc_changed        = false;
    json* updated_item = nullptr;
    json live_item;
    std::shared_ptr<audio::PlaybackItem> live_cue;
    std::vector<audio::CueId> retiring_cues;

    // Captured under mutex_, applied to the engine loop state and the sequencer
    // snapshot AFTER the lock is released — so out point / crossfade / stop-fade /
    // end-behaviour edits take effect on an already-playing cue without a replay,
    // mirroring how the engine's raw out-point already updates live.
    bool         have_seq_cue     = false;
    audio::CueId seq_cue;
    double       seq_in_point     = 0.0;
    double       seq_out_point    = 0.0;
    double       seq_crossfade    = 0.0;
    double       seq_stop_fade    = 0.0;
    double       seq_file_duration = 0.0;
    bool         seq_sn_enabled   = false;
    double       seq_sn_time      = 0.0;
    bool         seq_sn_fade_out  = false;
    double       seq_fade_out_dur = 1.0;
    std::string  seq_end_action;
    bool media_identity_will_change = false;
    {
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](json& item, const std::string&) {
            if (item.value("uuid", std::string{}) != uuid) return;
            for (const auto& [key, value] : patch.items()) {
                if (key != "mediaPath" && key != "mediaServerPath" &&
                    key != "mediaFileName") continue;
                if (!item.contains(key) || item[key] != value)
                    media_identity_will_change = true;
            }
        });
    }
    if (media_identity_will_change) {
        // Canonical lifecycle -> sequencer ordering. The document/engine
        // mutation below cannot expose the replacement to an old action.
        std::lock_guard slock{sequencer_mutex_};
        playback_generations_.cancel(uuid);
        for (auto it = sequenced_items_.begin();
             it != sequenced_items_.end();) {
            if (it->uuid != uuid) {
                ++it;
                continue;
            }
            media_swap_items.push_back(std::move(*it));
            it = sequenced_items_.erase(it);
        }
    }
    {
        std::lock_guard lock{mutex_};
        for_each_item(document_,
            [&](json& it, const std::string& /*parent*/) {
                if (it.value("uuid", std::string{}) != uuid) return;
                for (auto& [k, v] : patch.items()) {
                    if (k == "uuid") continue;
                    if (k == "mediaPath" || k == "mediaServerPath" ||
                        k == "mediaFileName") {
                        if (!it.contains(k) || it[k] != v)
                            media_path_changed = true;
                    }
                    if (k == "ltcEnabled" || k == "ltcStartTimecode" ||
                        k == "ltcFrameRate") {
                        if (!it.contains(k) || it[k] != v)
                            ltc_changed = true;
                    }
                    it[k] = v;
                }
                touched = true;
                updated_item = &it;
            });

        if (touched && (patch.contains("groupGainDb") || patch.contains("children") || patch.contains("type")))
            refresh_group_gains_locked();
        if (touched && media_path_changed && updated_item &&
            updated_item->value("type", std::string{}) == "audio") {
            // The media file behind this item changed: retire the old cue and
            // queue a fresh decode on the loader thread. Doing it inline (via
            // mirror_items_to_engine_locked) meant the decode ran under mutex_
            // and blocked every other request for its duration (#43).
            auto old = item_uuid_to_cue_.find(uuid);
            if (old != item_uuid_to_cue_.end()) {
                retiring_cues.push_back(old->second);
                if (auto cue = engine_.find_cue(old->second)) cue->stop_now();
                cues_.erase(old->second.value);
                item_uuid_to_cue_.erase(old);
            }
            begin_item_load_locked(uuid, media_paths(*updated_item, document_.value("folderPath", std::string{})), *updated_item);
        } else if (touched && media_path_changed) {
            retiring_cues = retire_missing_item_cues_locked();
        } else if (touched && updated_item) {
            const auto cit = item_uuid_to_cue_.find(uuid);
            if (cit != item_uuid_to_cue_.end()) {
                live_cue = engine_.find_cue(cit->second);
                live_item = *updated_item;
            }
        }

        // Snapshot the sequencing-relevant fields so the playing cue's
        // auto-advance/crossfade/stop-fade/loop timing can be refreshed live
        // (done below, after releasing mutex_, to keep the existing lock order).
        if (touched && updated_item) {
            auto cit = item_uuid_to_cue_.find(uuid);
            if (cit != item_uuid_to_cue_.end()) {
                have_seq_cue  = true;
                seq_cue       = cit->second;
                const json& it = *updated_item;
                seq_in_point  = json_get_or(it, "inPoint",  0.0);
                seq_out_point = json_get_or(it, "outPoint", 0.0);
                seq_crossfade = json_get_or(it, "crossFade", 0.0);
                seq_stop_fade = json_get_or(it, "stopFade",  0.0);
                seq_sn_enabled   = json_get_or(it, "startNextEnabled", false);
                seq_sn_time      = json_get_or(it, "startNextTime",    0.0);
                seq_sn_fade_out  = json_get_or(it, "startNextFadeOut", false);
                seq_fade_out_dur = json_get_or(it, "fadeOutDuration",  1.0);
                if (it.contains("endBehavior") && it["endBehavior"].is_object())
                    seq_end_action = json_get_or(it["endBehavior"], "action", std::string{});
                auto cm_it = cues_.find(cit->second.value);
                if (cm_it != cues_.end())
                    seq_file_duration = cm_it->second.duration_seconds;
            }
        }
    }

    if (!retiring_cues.empty()) {
        std::lock_guard slock{sequencer_mutex_};
        // shortcut: linear retirement lookup; use a cue-id set if large removals profile slow.
        for (auto it = sequenced_items_.begin(); it != sequenced_items_.end();) {
            if (std::find(retiring_cues.begin(), retiring_cues.end(), it->cue_id) == retiring_cues.end()) {
                ++it; continue;
            }
            playback_generations_.cancel(it->uuid);
            media_swap_items.push_back(std::move(*it));
            it = sequenced_items_.erase(it);
        }
    }
    for (const auto& item : media_swap_items) release_duck_owners(item);
    // Publish the fast levels with the edit. A start need not wait for an
    // unrelated decoder, and a same-cue start must see the committed fades.
    if (live_cue) apply_audio_item_levels(live_item, live_cue);
    lifecycle_lock.unlock();
    for (const auto& cue : retiring_cues) engine_.unload_cue(cue);
    if (live_cue) {
        const json& it = live_item;
        if (patch.contains("outPoint") && it["outPoint"].is_number()) {
            live_cue->set_out_point_seconds(it["outPoint"].get<double>());
        }
        // LTC property update: configure the PlaybackItem in-place.
        if (ltc_changed) {
            const bool ltc_on = it.value("ltcEnabled", false);
            const std::string tc_str = it.value("ltcStartTimecode",
                                                std::string{"00:00:00:00"});
            const int fps_idx = it.value("ltcFrameRate", 4);
            live_cue->set_ltc_enabled(ltc_on);
            const auto offset = parse_smpte_timecode_to_ns(tc_str, fps_idx);
            if (ltc_on) {
                live_cue->set_ltc_frame_rate(fps_index_to_rate(fps_idx));
                live_cue->set_ltc_offset(offset);
            }
            std::lock_guard lock{mutex_};
            if (ltc_on) {
                auto cm_it = cues_.find(live_cue->id().value);
                if (cm_it != cues_.end()) {
                    cm_it->second.ltc_enabled          = true;
                    cm_it->second.ltc_frame_rate_index = fps_idx;
                    cm_it->second.ltc_offset_ns        = offset;
                    cm_it->second.ltc_start_timecode   = tc_str;
                }
            } else {
                auto cm_it = cues_.find(live_cue->id().value);
                if (cm_it != cues_.end())
                    cm_it->second.ltc_enabled = false;
            }
        }
    }
    lifecycle_lock.lock();

    // Live-apply loop + sequencer timing for an already-playing cue. The engine
    // out-point / fades were applied without project locks; here we keep the
    // audio-thread loop state and the sequencer snapshot in sync so changes to
    // out point / crossfade / stop-fade / end-behaviour take effect immediately
    // (the sequencer loop only updates a matching entry, so this is a no-op when
    // the item isn't currently sequenced).
    if (have_seq_cue) {
        const bool saved_looping = (seq_end_action == "loop");
        const bool sn_on = !saved_looping && seq_sn_enabled && seq_sn_time > 0.0;
        const auto playback = engine_.find_cue(seq_cue);
        bool continuation_armed = false;
        {
            std::lock_guard slock{sequencer_mutex_};
            for (auto& si : sequenced_items_) {
                if (si.uuid != uuid) continue;
                continuation_armed = si.continue_armed;
                if (continuation_armed) {
                    // Runtime Cue to Continue owns this pass until it ends.
                    // Saved-property edits must not silently turn looping back on.
                    si.crossfade_sec = 0.0;
                    si.stop_fade_sec = 0.0;
                    si.start_next_time = 0.0;
                    si.start_next_fade_sec = 0.0;
                    si.effective_end = 0.0;
                    si.end_frame = 0;
                } else {
                    si.end_action = seq_end_action;
                    si.crossfade_sec = saved_looping || sn_on ? 0.0 : seq_crossfade;
                    si.stop_fade_sec = saved_looping ? 0.0 : seq_stop_fade;
                    si.start_next_time = sn_on ? seq_sn_time : 0.0;
                    si.start_next_fade_sec = (sn_on && seq_sn_fade_out)
                                                 ? seq_fade_out_dur : 0.0;
                    si.effective_end = saved_looping
                        ? 0.0
                        : ((seq_out_point > 0.0) ? seq_out_point : seq_file_duration);
                    si.end_frame = !saved_looping && playback ? playback->end_frame() : 0;
                    if (si.end_frame > 0)
                        si.effective_end = static_cast<double>(si.end_frame) / playback->desc().mix_sample_rate;
                }
                break;
            }
        }
        if (!continuation_armed && (patch.contains("outPoint") || patch.contains("inPoint") || patch.contains("endBehavior"))) {
            if (auto pi = engine_.find_cue(seq_cue)) {
                lifecycle_lock.unlock();
                pi->set_loop(saved_looping, seq_in_point);
                lifecycle_lock.lock();
            }
        }
    }

    // Route (or re-route) the LTC channel after releasing mutex_ so
    // ensure_device_routing() can safely acquire it.
    if (touched && ltc_changed)
        apply_ltc_device_routing();
    if (touched && (patch.contains("backupMusicGroup") || patch.contains("keepMusicGoing") || native_patch ||
                    patch.contains("startBehavior"))) {
        if (source_ownership.owns_lock()) source_ownership.unlock();
        // An edit can invalidate the cached start for this cue or change a group's opening cue.
        prepare_music_backups();
    }
    return touched;
}

bool ProjectState::remove_item(const std::string& uuid) {
    std::lock_guard preparation_lock{playback_preparation_mutex_};
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    cancel_group_runs_for_item(uuid);
    bool removed = false;
    bool cleared_next = false;
    std::vector<audio::CueId> retiring_cues;
    std::function<bool(json&)> erase_from;
    erase_from = [&](json& arr) -> bool {
        if (!arr.is_array()) return false;
        for (auto it = arr.begin(); it != arr.end(); ++it) {
            if (!it->is_object()) continue;
            if (it->value("uuid", std::string{}) == uuid) {
                arr.erase(it);
                return true;
            }
            if (it->value("type", std::string{}) == "group" &&
                it->contains("children")) {
                if (erase_from((*it)["children"])) return true;
            }
        }
        return false;
    };
    {
        std::lock_guard lock{mutex_};
        if (document_.contains("items")) {
            removed = erase_from(document_["items"]);
        }
        if (!removed && document_.contains("quickPlayItems")) {
            removed = erase_from(document_["quickPlayItems"]);
        }
        // Clean up QuickPlay slot bindings that reference this uuid.
        if (document_.contains("quickPlaySlots") && document_["quickPlaySlots"].is_array()) {
            auto& arr = document_["quickPlaySlots"];
            arr.erase(std::remove_if(arr.begin(), arr.end(),
                                     [&](const json& c){
                                         return c.value("itemUuid", std::string{}) == uuid;
                                     }),
                      arr.end());
        }
        if (removed) {
            retiring_cues = retire_missing_item_cues_locked();
            refresh_group_gains_locked();
            // Up Next on the deleted cue (or inside a deleted group) pointed at
            // nothing: GO answered "nothing armed" and every follow failed.
            if (!next_item_override_.empty()) {
                bool armed_exists = false;
                for_each_item(document_, [&](json& item, const std::string&) {
                    if (item.value("uuid", std::string{}) == next_item_override_) armed_exists = true;
                });
                if (!armed_exists) {
                    next_item_override_.clear();
                    next_item_override_manual_ = false;
                    next_item_for_go_only_ = false;
                    cleared_next = true;
                }
            }
        }
    }
    if (removed) {
        (void)stop_card_item(uuid);
        std::string active_card;
        std::string active_linked;
        {
            std::lock_guard lock{mutex_};
            active_card = active_card_uuid_;
            active_linked = active_linked_media_uuid_;
        }
        if (!active_card.empty()) {
            bool active_card_exists = false;
            bool linked_media_exists = active_linked.empty();
            for_each_item(document_, [&](const json& item, const std::string&) {
                if (item.value("uuid", std::string{}) == active_card) active_card_exists = true;
                if (!active_linked.empty() && item.value("uuid", std::string{}) == active_linked)
                    linked_media_exists = true;
            });
            if (!active_card_exists || !linked_media_exists) (void)stop_card_item(active_card);
        }
        std::vector<SequencedItem> removed_items;
        {
            std::lock_guard slock{sequencer_mutex_};
            playback_generations_.cancel(uuid);
            // shortcut: linear retirement lookup; use a cue-id set if large removals profile slow.
            for (auto it = sequenced_items_.begin(); it != sequenced_items_.end();) {
                if (it->uuid != uuid &&
                    std::find(retiring_cues.begin(), retiring_cues.end(), it->cue_id) == retiring_cues.end()) {
                    ++it; continue;
                }
                playback_generations_.cancel(it->uuid);
                removed_items.push_back(std::move(*it));
                it = sequenced_items_.erase(it);
            }
        }
        for (const auto& item : removed_items) release_duck_owners(item);
    }
    lifecycle_lock.unlock();
    for (const auto& cue : retiring_cues) engine_.unload_cue(cue);
    if (cleared_next) {
        cancel_prepared_follows();
        announce_cleared_next_item();
    }
    if (removed) prepare_music_backups();
    return removed;
}

json* ProjectState::playlist_siblings_locked(const std::string& parent_uuid) {
    json* target = nullptr;
    if (parent_uuid.empty()) {
        if (document_.contains("items") && document_["items"].is_array()) {
            target = &document_["items"];
        }
    } else {
        for_each_item(document_,
            [&](json& it, const std::string& /*parent*/) {
                if (target) return;
                if (it.value("uuid", std::string{}) == parent_uuid &&
                    it.value("type", std::string{}) == "group" &&
                    it.contains("children") && it["children"].is_array()) {
                    target = &it["children"];
                }
            });
    }
    return target;
}

bool ProjectState::reorder_items(const std::vector<std::string>& uuids,
                                 const std::string& parent_uuid) {
    std::unique_lock lock{mutex_};
    auto* target = playlist_siblings_locked(parent_uuid);
    if (!target) return false;

    // Pull items out into a uuid → json map, then rebuild in the requested
    // order. Items whose uuid isn't in `uuids` are appended at the end so we
    // never lose data on a partial reorder.
    std::unordered_map<std::string, json> by_uuid;
    for (auto& it : *target) {
        if (it.is_object()) {
            by_uuid.emplace(it.value("uuid", std::string{}), std::move(it));
        }
    }
    json rebuilt = json::array();
    for (const auto& u : uuids) {
        auto found = by_uuid.find(u);
        if (found != by_uuid.end()) {
            rebuilt.push_back(std::move(found->second));
            by_uuid.erase(found);
        }
    }
    for (auto& [_, v] : by_uuid) rebuilt.push_back(std::move(v));
    *target = std::move(rebuilt);
    lock.unlock();
    prepare_music_backups();
    return true;
}

json ProjectState::shuffle_items(const std::vector<std::string>& before,
                                 const std::string& parent_uuid) {
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    const bool whole_playlist = parent_uuid.empty();
    std::unordered_set<std::string> in_use;
    std::vector<json> live_index_paths;
    {
        std::lock_guard lock{sequencer_mutex_};
        for (const auto& item : sequenced_items_) {
            in_use.insert(item.uuid);
            if (item.prepared_follow) in_use.insert(item.prepared_target_uuid);
            if (item.continue_armed && !item.continue_target_uuid.empty())
                in_use.insert(item.continue_target_uuid);
            for (const auto& entry : item.custom_actions) {
                if (!entry.action.is_object() || json_get_or(entry.action, "type", std::string{}) != "play-index")
                    continue;
                if (const auto path = entry.action.find("index"); path != entry.action.end())
                    live_index_paths.push_back(*path);
            }
        }
        for (const auto& run : group_runs_) {
            in_use.insert(run.group_uuid);
            if (run.end_action == "goto-index") live_index_paths.emplace_back(run.target_index);
        }
    }
    std::optional<std::string> rearm;
    auto order = before;
    {
        std::lock_guard lock{mutex_};
        for (const auto& [uuid, id] : item_uuid_to_cue_) {
            const auto cue = engine_.find_cue(id);
            if (cue && cue->stats().transport != audio::TransportState::Stopped) in_use.insert(uuid);
        }
        auto* target = playlist_siblings_locked(parent_uuid);
        if (!target || before.size() != target->size()) return {{"status", "changed"}};
        for (std::size_t i = 0; i < before.size(); ++i) {
            if (before[i] != (*target)[i].value("uuid", std::string{}))
                return {{"status", "changed"}};
        }

        std::vector<bool> fixed(before.size());
        // Keep the played prefix and committed handoff together. Moving either
        // across the current cue could replay a cue or skip it on the next advance.
        const auto branch_in_use = [&](const auto& self, const json& item) -> bool {
            if (in_use.contains(item.value("uuid", std::string{}))) return true;
            const auto children = item.find("children");
            return children != item.end() && children->is_array() &&
                std::any_of(children->begin(), children->end(), [&](const json& child) {
                    return child.is_object() && self(self, child);
                });
        };
        std::size_t fixed_prefix = in_use.empty() ? 0 : before.size();
        while (fixed_prefix > 0 && !branch_in_use(branch_in_use, (*target)[fixed_prefix - 1]))
            --fixed_prefix;
        std::fill_n(fixed.begin(), fixed_prefix, true);

        // A position-based action follows its cue number. Leave its branch
        // in place at this level so the shuffle can't change what it fires.
        const auto hold_target = [&](const json& path) {
            if (!path.is_array() || !std::all_of(path.begin(), path.end(), [](const json& n) {
                return n.is_number_integer() && n >= 0 && n <= std::numeric_limits<int>::max();
            })) return;
            std::vector<int> ancestors;
            for (const auto& part : path) {
                const int position = part.get<int>();
                if (parent_uuid.empty() || resolve_index_path_locked(ancestors) == parent_uuid) {
                    if (position >= 0 && static_cast<std::size_t>(position) < fixed.size())
                        fixed[position] = true;
                    return;
                }
                ancestors.push_back(position);
            }
        };
        // Live actions may still use the path captured before a Properties edit.
        for (const auto& path : live_index_paths) hold_target(path);
        for_each_item(document_, [&](json& item, const std::string&) {
            for (const auto* key : {"startBehavior", "endBehavior"}) {
                const auto behavior = item.find(key);
                if (behavior != item.end() && behavior->is_object()) {
                    const auto action = json_get_or(*behavior, "action", std::string{});
                    const auto path = behavior->find("targetIndex");
                    if (path != behavior->end() &&
                        (action == "play-index" || action == "goto-index" ||
                         (action == "loop" && json_get_or(*behavior, "targetUuid", std::string{}).empty())))
                        hold_target(*path);
                }
            }
            const auto actions = item.find("customActions");
            if (actions == item.end() || !actions->is_array()) return;
            for (const auto& entry : *actions) {
                const auto action = entry.find("action");
                if (action != entry.end() && action->is_object() &&
                    json_get_or(*action, "type", std::string{}) == "play-index") {
                    const auto path = action->find("index");
                    if (path != action->end()) hold_target(*path);
                }
            }
        });
        std::vector<std::size_t> positions;
        for (std::size_t i = 0; i < fixed.size(); ++i)
            if (!fixed[i]) positions.push_back(i);
        if (positions.size() < 2)
            return {{"status", before.size() < 2 ? "tooFew" : fixed_prefix > 0 ? "upcoming" : "linked"}};

        auto permutation = positions;
        static thread_local std::mt19937 rng{std::random_device{}()};
        std::shuffle(permutation.begin(), permutation.end(), rng);
        if (permutation == positions) std::swap(permutation[0], permutation[1]);

        const bool was_initial = in_use.empty() && !next_item_for_go_only_ &&
                                 !next_item_override_manual_ && !next_item_override_.empty() &&
                                 next_item_override_ == first_playable_item_uuid_locked(target);
        json moved = json::array();
        moved.get_ref<json::array_t&>().reserve(permutation.size());
        for (std::size_t i = 0; i < positions.size(); ++i) order[positions[i]] = before[permutation[i]];
        for (const auto position : permutation) moved.push_back(std::move((*target)[position]));
        for (std::size_t i = 0; i < positions.size(); ++i)
            (*target)[positions[i]] = std::move(moved[i]);
        if (was_initial) rearm = first_playable_item_uuid_locked(target);
        // A new first cue supersedes the old automatic target on an idle list.
        if (whole_playlist && was_initial) ++playback_intent_revision_;
    }
    if (rearm) (void)set_next_item_override(*rearm, /*manual=*/false);
    prepare_music_backups();
    return {{"status", "ok"}, {"uuids", std::move(order)}};
}

std::optional<std::filesystem::path>
ProjectState::resolve_item_path(const std::string& uuid) const {
    const auto snapshot = [&] {
        detail::MediaPaths paths;
        for_each_item(const_cast<json&>(document_), [&](json& item, const std::string&) {
            if (item.value("uuid", std::string{}) == uuid)
                paths = media_paths(item, document_.value("folderPath", std::string{}));
        });
        return paths;
    };
    std::unique_lock lock{mutex_};
    const auto paths = snapshot();
    if (paths.preferred.empty()) return std::nullopt;
    if (paths.fallback.empty() || paths.preferred == paths.fallback) return paths.preferred;
    const auto generation = document_generation_;
    lock.unlock();
    const auto path = resolve_media_path(paths);
    lock.lock();
    if (generation != document_generation_ || paths != snapshot()) return std::nullopt;
    return path;
}
std::optional<long long>
ProjectState::item_trigger_seq(const std::string& uuid) const {
    std::lock_guard lock{mutex_};
    const auto it = item_trigger_seq_.find(uuid);
    if (it == item_trigger_seq_.end()) return std::nullopt;
    return it->second;
}

std::optional<audio::CueId>
ProjectState::item_to_cue_id(const std::string& uuid) const {
    std::lock_guard lock{mutex_};
    auto it = item_uuid_to_cue_.find(uuid);
    if (it == item_uuid_to_cue_.end()) return std::nullopt;
    return it->second;
}

std::optional<std::string>
ProjectState::cue_to_item_uuid(const audio::CueId& id) const {
    std::lock_guard lock{mutex_};
    for (const auto& [uuid, cue_id] : item_uuid_to_cue_) {
        if (cue_id.value == id.value) return uuid;
    }
    return std::nullopt;
}

std::string ProjectState::resolve_next_item_locked(const std::string& current_uuid,
                                                   bool manual_go) const {
    // The lookup is read-only; we need a mutable json& to satisfy for_each_item
    // (which itself only reads). const_cast is safe here for the same reason
    // as in resolve_item_path().
    json& doc = const_cast<json&>(document_);

    // 1) Find the current item + its endBehavior.
    std::string end_action;
    std::string end_target_uuid;
    std::vector<int> end_target_index;
    bool found = false;
    bool current_is_card = false;
    for_each_item(doc,
        [&](json& it, const std::string& parent) {
            if (found) return;
            if (it.value("uuid", std::string{}) != current_uuid) return;
            found = true;
            current_is_card = it.value("type", std::string{}) == "card";
            if (it.contains("endBehavior") && it["endBehavior"].is_object()) {
                const auto& eb = it["endBehavior"];
                end_action      = eb.value("action", std::string{"nothing"});
                end_target_uuid = eb.value("targetUuid", std::string{});
                if (eb.contains("targetIndex") && eb["targetIndex"].is_array()) {
                    for (const auto& index : eb["targetIndex"]) {
                        if (!index.is_number_integer() || index < 0 ||
                            index > std::numeric_limits<int>::max()) {
                            end_target_index.clear();
                            return;
                        }
                        end_target_index.push_back(index.get<int>());
                    }
                }
            }
        });
    if (!found) return {};

    if (manual_go) {
        // GO while a loop plays moves on, where Cue to Continue would go.
        if (end_action == "loop") return resolve_loop_continuation_target_locked(current_uuid);
        if (current_is_card && (end_action.empty() || end_action == "nothing")) {
            end_action = "next";
        } else if (end_action == "nothing" || end_action.empty()) {
            const auto settings = doc.find("settings");
            if (settings != doc.end() && settings->is_object() &&
                !json_get_or(*settings, "autoCueNextWithoutEndBehavior", true)) return {};
            end_action = "next";
        }
    }

    if (end_action == "goto-item" && !end_target_uuid.empty()) {
        return end_target_uuid;
    }
    if (end_action == "goto-index") {
        return resolve_index_path_locked(end_target_index);
    }
    if (end_action == "loop" || end_action == "nothing" || end_action.empty()) {
        return {};   // either replay self or stop; nothing new to prime
    }
    if (end_action != "next") return {};

    // 2) "next" — find the next media sibling, climbing out of groups
    // when the current item is the last child in one or more groups.
    std::string result;
    std::function<bool(const json&, std::string&)> find_after = [&](const json& arr, std::string& next) {
        if (!arr.is_array()) return false;
        for (std::size_t i = 0; i < arr.size(); ++i) {
            if (!arr[i].is_object()) continue;
            if (arr[i].value("uuid", std::string{}) == current_uuid) {
                if (i + 1 < arr.size() && arr[i + 1].is_object())
                    next = arr[i + 1].value("uuid", std::string{});
                return true;
            }
            if (arr[i].value("type", std::string{}) != "group" || !arr[i].contains("children")) continue;
            if (!find_after(arr[i]["children"], next)) continue;
            if (next.empty() && i + 1 < arr.size() && arr[i + 1].is_object())
                next = arr[i + 1].value("uuid", std::string{});
            return true;
        }
        return false;
    };
    if (doc.contains("items")) (void)find_after(doc["items"], result);
    return result;
}

std::string ProjectState::resolve_loop_continuation_target_locked(
    const std::string& current_uuid) const {
    // Read-only walk; for_each_item takes json& (see resolve_next_item_locked).
    json& doc = const_cast<json&>(document_);
    const json* current = nullptr;
    std::string parent_uuid;
    for_each_item(doc, [&](json& item, const std::string& parent) {
        if (current || item.value("uuid", std::string{}) != current_uuid) return;
        current = &item;
        parent_uuid = parent;
    });
    if (!current) return {};

    if (current->contains("endBehavior") &&
        (*current)["endBehavior"].is_object()) {
        const auto& end = (*current)["endBehavior"];
        const auto target_uuid = end.value("targetUuid", std::string{});
        if (!target_uuid.empty()) return target_uuid;
        if (end.contains("targetIndex") && end["targetIndex"].is_array()) {
            std::vector<int> target_index;
            for (const auto& value : end["targetIndex"]) {
                if (value.is_number_integer()) target_index.push_back(value.get<int>());
            }
            return resolve_index_path_locked(target_index);
        }
    }

    const auto next_in = [&](const json& items) -> std::string {
        if (!items.is_array()) return {};
        for (std::size_t i = 0; i + 1 < items.size(); ++i) {
            if (!items[i].is_object() ||
                items[i].value("uuid", std::string{}) != current_uuid) continue;
            return items[i + 1].is_object()
                ? items[i + 1].value("uuid", std::string{})
                : std::string{};
        }
        return {};
    };
    if (parent_uuid.empty()) {
        return doc.contains("items") ? next_in(doc["items"]) : std::string{};
    }
    std::string next_uuid;
    for_each_item(doc, [&](json& item, const std::string&) {
        if (!next_uuid.empty() || item.value("uuid", std::string{}) != parent_uuid ||
            item.value("type", std::string{}) != "group" ||
            !item.contains("children")) return;
        next_uuid = next_in(item["children"]);
    });
    return next_uuid;
}

// Resolve an index path (array of child indices) to a uuid. Mirrors the
// client's findItemByIndex: start at the top-level `items`, and at each level
// descend into the selected item's `children` when it is a group.
std::string ProjectState::resolve_index_path_locked(const std::vector<int>& path) const {
    if (path.empty()) return {};
    if (!document_.contains("items") || !document_["items"].is_array()) return {};

    const json* arr     = &document_["items"];
    const json* current = nullptr;
    for (int idx : path) {
        if (!arr || !arr->is_array()) return {};
        if (idx < 0 || idx >= static_cast<int>(arr->size())) return {};
        current = &(*arr)[static_cast<std::size_t>(idx)];
        if (!current->is_object()) return {};
        if (current->value("type", std::string{}) == "group" &&
            current->contains("children") && (*current)["children"].is_array()) {
            arr = &(*current)["children"];
        } else {
            arr = nullptr;   // leaf — any remaining path components are invalid
        }
    }
    return current ? current->value("uuid", std::string{}) : std::string{};
}

std::string ProjectState::first_playable_item_uuid_locked(const json* scope) const {
    if (!scope && !document_.contains("items")) return {};
    std::string result;
    std::function<void(const json&)> walk = [&](const json& arr) {
        if (!result.empty() || !arr.is_array()) return;
        for (const auto& it : arr) {
            if (!result.empty()) return;
            if (!it.is_object()) continue;
            const auto type = it.value("type", std::string{});
            // Cards are manually fired by the client; arming them here lets
            // Play Next/Space traverse a mixed audio/card playlist.
            if (type == "audio" || type == "card") {
                result = it.value("uuid", std::string{});
                return;
            }
            if (type == "group" && it.contains("children"))
                walk(it["children"]);
        }
    };
    walk(scope ? *scope : document_["items"]);
    return result;
}

std::vector<std::string> ProjectState::flat_item_uuids_locked() const {
    std::vector<std::string> out;
    if (!document_.contains("items") || !document_["items"].is_array()) return out;
    std::function<void(const json&)> walk = [&](const json& arr) {
        if (!arr.is_array()) return;
        for (const auto& it : arr) {
            if (!it.is_object()) continue;
            const auto uuid = it.value("uuid", std::string{});
            if (!uuid.empty()) out.push_back(uuid);
            if (it.value("type", std::string{}) == "group" && it.contains("children"))
                walk(it["children"]);
        }
    };
    walk(document_["items"]);
    return out;
}

// Public thread-safe wrapper: resolve an index path to an item uuid.
std::string ProjectState::item_uuid_by_index(const std::vector<int>& path) const {
    std::lock_guard lock{mutex_};
    return resolve_index_path_locked(path);
}

// ---------------------------------------------------------------------------
// Item-level transport with ducking + in/out point semantics.
// ---------------------------------------------------------------------------
bool ProjectState::play_item(const std::string& uuid,
                             double fade_in_override_sec,
                             const audio::CueId& exclude_from_ducking,
                             double start_position_override_sec,
                             std::optional<std::uint64_t> expected_stop_revision,
                             json* playback_instance) {
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    if (playback_instance) *playback_instance = nullptr;
    if (expected_stop_revision && *expected_stop_revision != stop_revision()) return false;
    if (start_position_override_sec < 0.0 && item_starting(uuid)) return true;
    ++playback_intent_revision_;
    const bool played = play_item_impl(lifecycle_lock, uuid, fade_in_override_sec, exclude_from_ducking,
                                       start_position_override_sec, ItemPlayPhase::Immediate);
    // Capture under the same lifecycle lock as the successful start. A later
    // trigger, including one from another controller, must not own this receipt.
    if (played && playback_instance) {
        if (const auto seq = item_trigger_seq(uuid))
            *playback_instance = {{"trigger_seq", *seq}, {"project_session_id", project_session_id()}};
    }
    return played;
}

bool ProjectState::stop_item_instance(const std::string& uuid, long long trigger_seq,
                                      const std::string& project_session) {
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    if (project_session != project_session_id() || item_trigger_seq(uuid) != trigger_seq)
        return true;
    // Test and stop are atomic with respect to starts and project switches.
    return stop_item(uuid);
}

std::uint64_t ProjectState::playback_intent_revision() {
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    return playback_intent_revision_;
}

bool ProjectState::resume_item(const std::string& uuid, double position_sec,
                               std::uint64_t expected_intent_revision) {
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    if (expected_intent_revision != playback_intent_revision_ ||
        !std::isfinite(position_sec) || position_sec < 0.0) return false;
    ++playback_intent_revision_;
    return play_item_impl(lifecycle_lock, uuid, -1.0, audio::CueId{}, position_sec, ItemPlayPhase::Recovery);
}

std::string ProjectState::active_card_uuid() const {
    std::lock_guard lock{mutex_};
    return active_card_uuid_;
}

std::string ProjectState::active_card_origin() const {
    std::lock_guard lock{mutex_};
    return active_card_origin_;
}

bool ProjectState::play_card_item(const std::string& uuid, bool quick_play) {
    json card;
    {
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](const json& item, const std::string&) {
            if (item.value("uuid", std::string{}) == uuid && item.value("type", std::string{}) == "card") card = item;
        });
        if (card.empty()) return false;
    }
    // A card cue replaces whatever is on air, exactly like starting a video.
    std::vector<std::pair<std::string, audio::CueId>> cues;
    {
        std::lock_guard lock{mutex_};
        for (const auto& [item_uuid, cue] : item_uuid_to_cue_)
            if (item_uuid != uuid) cues.emplace_back(item_uuid, cue);
    }
    std::vector<std::string> other_media;
    for (const auto& [item_uuid, cue] : cues) {
        const auto playing = engine_.find_cue(cue);
        if (playing && playing->stats().transport != audio::TransportState::Stopped)
            other_media.push_back(item_uuid);
    }
    const auto previous_card = active_card_uuid();
    if (!previous_card.empty() && previous_card != uuid) other_media.push_back(previous_card);
    // Assigned audio is an independent preview player, not a linked cue.
    // Card playback never starts it or advances the playlist through it.
    for (const auto& other_uuid : other_media) (void)stop_item(other_uuid, uuid);
    long long trigger_seq = 0;
    std::string following;
    std::string origin;
    std::function<void(const json&)> cb;
    {
        std::lock_guard lock{mutex_};
        active_card_uuid_ = uuid;
        active_card_origin_ = quick_play ? "quickplay" : "playlist";
        active_linked_media_uuid_.clear();
        trigger_seq = ++trigger_seq_counter_;
        item_trigger_seq_[uuid] = trigger_seq;
        following = resolve_next_item_locked(uuid, /*manual_go=*/true);
        origin = active_card_origin_;
        cb = ui_state_broadcaster_;
    }
    if (!quick_play) (void)set_next_item_override(following, /*manual=*/false);
    if (cb) cb(json{{"type", "doc_patch"}, {"op", "card_play"},
                    {"itemUuid", uuid}, {"triggerSeq", trigger_seq}, {"origin", origin}, {"card", std::move(card)}});
    return true;
}

bool ProjectState::stop_card_item(const std::string& uuid, const std::string& replacement_uuid) {
    std::string linked_uuid;
    std::function<void(const json&)> cb;
    {
        std::lock_guard lock{mutex_};
        if (active_card_uuid_.empty() || active_card_uuid_ != uuid) return false;
        linked_uuid = active_linked_media_uuid_;
        active_linked_media_uuid_.clear();
        active_card_uuid_.clear();
        active_card_origin_ = "playlist";
        cb = ui_state_broadcaster_;
    }
    if (cb) cb(json{{"type", "doc_patch"}, {"op", "card_stop"}, {"itemUuid", uuid}});
    if (!linked_uuid.empty()) (void)stop_item(linked_uuid, replacement_uuid);
    return true;
}

bool ProjectState::active_link_contains(const std::string& uuid) {
    std::lock_guard lock{mutex_};
    if (active_linked_media_uuid_.empty()) return false;
    if (uuid == active_linked_media_uuid_) return true;
    bool contains = false;
    std::function<bool(const json&)> has_uuid = [&](const json& node) {
        if (node.value("uuid", std::string{}) == uuid) return true;
        if (node.contains("children") && node["children"].is_array())
            for (const auto& child : node["children"]) if (has_uuid(child)) return true;
        return false;
    };
    for_each_item(document_, [&](const json& item, const std::string&) {
        if (item.value("uuid", std::string{}) == active_linked_media_uuid_ &&
            item.value("type", std::string{}) == "group") contains = has_uuid(item);
    });
    return contains;
}

bool ProjectState::handle_linked_media_finished(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const std::string& uuid) {
    std::string card_uuid;
    {
        std::lock_guard lock{mutex_};
        if (uuid != active_linked_media_uuid_) return false;
        active_linked_media_uuid_.clear();
        card_uuid = active_card_uuid_;
    }
    if (card_uuid.empty()) return false;
    bool advance = false;
    std::string following;
    {
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](const json& item, const std::string&) {
            if (item.value("uuid", std::string{}) == card_uuid && item.value("type", std::string{}) == "card")
                advance = item.value("advanceOnLinkedMediaEnd", false);
        });
        following = resolve_next_item_locked(card_uuid, /*manual_go=*/true);
    }
    if (advance && !following.empty() &&
        trigger_item_impl(lifecycle_lock, following, -1.0, audio::CueId{}, true, {}, false, false)) return true;
    // Hold the card when configured, or when the next item cannot start. GO
    // remains armed on the following item rather than losing the show position.
    (void)set_next_item_override(following, /*manual=*/false);
    return true;
}

bool ProjectState::play_item_impl(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const std::string& uuid,
                                double fade_in_override_sec,
                                const audio::CueId& exclude_from_ducking,
                                double start_position_override_sec,
                                ItemPlayPhase phase) {
  // Guard the whole body: a malformed item field must never throw uncaught
  // into the network layer. (#5)
  try {
    bool is_card = false;
    bool card_is_quick_play = false;
    {
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](const json& item, const std::string&) {
            if (item.value("uuid", std::string{}) == uuid && item.value("type", std::string{}) == "card") {
                is_card = true;
                const auto& index = item["index"];
                card_is_quick_play = !index.is_array() || index.empty() ||
                    std::any_of(index.begin(), index.end(), [](const json& value) {
                        return !value.is_number_integer() || value.get<int>() < 0;
                    });
            }
        });
    }
    if (is_card) return play_card_item(uuid, card_is_quick_play);
    // Pending loader work is refused; cold decoder work releases lifecycle ownership below.
    if (!item_ready_to_play(uuid)) return false;
    // Once the next item is ready, its play attempt owns the transition even
    // if a later preparation step fails; the outgoing card must not linger.
    if (!active_link_contains(uuid)) (void)stop_card_item(active_card_uuid(), uuid);
    const auto intent = playback_intent_revision_;
    const auto generation = document_generation_;
    const bool buffered = phase == ItemPlayPhase::Buffered || phase == ItemPlayPhase::PrepareBuffered;
    const bool preparing = phase == ItemPlayPhase::Prepare || phase == ItemPlayPhase::Validate ||
                           phase == ItemPlayPhase::PrepareBuffered;
    const bool recovering = phase == ItemPlayPhase::Recovery;
    const StartingMark starting{*this, uuid, intent, !preparing};

    // Snapshot everything we need under the lock, then release before
    // touching the engine (engine calls take their own locks).
    std::string  ducking_mode  = "stop-all";
    float        duck_level    = 0.2f;
    double       duck_attack_sec  = 0.25;
    double       duck_release_sec = 1.0;
    double       in_point      = 0.0;
    double       out_point     = 0.0;
    double       fade_out_dur  = 1.0;
    double       crossfade_sec = 0.0;
    static thread_local std::vector<std::string> start_chain;
    if (start_chain.size() >= 32 ||
        std::find(start_chain.begin(), start_chain.end(), uuid) != start_chain.end()) {
        Logger::warn("START BEHAVIOUR cycle suppressed at item '{}'", uuid);
        return false;
    }
    start_chain.push_back(uuid);
    struct StartChainPop {
        std::vector<std::string>& chain;
        ~StartChainPop() { chain.pop_back(); }
    } start_chain_pop{start_chain};
    double       stop_fade_sec = 0.0;
    bool         start_next_enabled  = false;
    double       start_next_time     = 0.0;
    bool         start_next_fade_out = false;
    std::string  device_override;
    std::string  start_behavior_action;
    std::string  start_behavior_target_uuid;
    std::string  start_behavior_next_uuid;
    std::vector<int> start_behavior_target_index;
    std::string  end_behavior_action;
    std::string  end_behavior_target_uuid;
    bool         quick_play = false;
    bool         quick_play_restarts = false;
    std::vector<int> end_behavior_target_index;
    audio::CueId target_cue;
    json item_snapshot;
    std::vector<audio::CueId> other_cues;
    std::unordered_map<std::string, std::string> item_uuids_by_cue;

    std::vector<ScheduledCustomAction> custom_actions_snapshot;
    {
        std::lock_guard lock{mutex_};
        auto cue_it = item_uuid_to_cue_.find(uuid);
        if (cue_it == item_uuid_to_cue_.end()) return false;
        target_cue = cue_it->second;

        // Locate the item JSON to read its behavior fields.
        json* found = nullptr;
        json& doc = document_;
        std::function<void(json&)> walk;
        walk = [&](json& arr) {
            if (found || !arr.is_array()) return;
            for (auto& it : arr) {
                if (found) return;
                if (!it.is_object()) continue;
                if (it.value("uuid", std::string{}) == uuid) { found = &it; return; }
                if (it.value("type", std::string{}) == "group" &&
                    it.contains("children")) walk(it["children"]);
            }
        };
        if (doc.contains("items"))              walk(doc["items"]);
        if (!found && doc.contains("quickPlayItems")) walk(doc["quickPlayItems"]);

        if (found) {
            item_snapshot = *found;
            quick_play    = is_quick_play_cue(*found);
            if (quick_play) {
                // Retrigger: "restart" (the default) or "ignore".
                const auto& settings = (*found)["quickPlay"];
                const auto retrigger = settings.find("retrigger");
                quick_play_restarts = retrigger == settings.end() || *retrigger != "ignore";
            }
            in_point      = json_get_or(*found, "inPoint",         0.0);
            out_point     = json_get_or(*found, "outPoint",         0.0);
            fade_out_dur  = json_get_or(*found, "fadeOutDuration",  1.0);
            crossfade_sec = json_get_or(*found, "crossFade",        0.0);
            stop_fade_sec = json_get_or(*found, "stopFade",         0.0);
            start_next_enabled  = json_get_or(*found, "startNextEnabled",  false);
            start_next_time     = json_get_or(*found, "startNextTime",     0.0);
            start_next_fade_out = json_get_or(*found, "startNextFadeOut",  false);
            if (found->contains("duckingBehavior") &&
                (*found)["duckingBehavior"].is_object()) {
                const auto& dk = (*found)["duckingBehavior"];
                ducking_mode = dk.value("mode",      std::string{"stop-all"});
                duck_level   = dk.value("duckLevel", 0.2f);
                duck_attack_sec = std::clamp(
                    json_get_or(dk, "duckFadeIn", 0.25), 0.0, 10.0);
                duck_release_sec = std::clamp(
                    json_get_or(dk, "duckFadeOut", 1.0), 0.0, 10.0);
            }
            if (found->contains("deviceOverride") &&
                (*found)["deviceOverride"].is_string()) {
                device_override = (*found)["deviceOverride"].get<std::string>();
            }
            if (found->contains("startBehavior") &&
                (*found)["startBehavior"].is_object()) {
                const auto& sb = (*found)["startBehavior"];
                start_behavior_action      = sb.value("action", std::string{});
                start_behavior_target_uuid = sb.value("targetUuid", std::string{});
                if (sb.contains("targetIndex") && sb["targetIndex"].is_array()) {
                    for (const auto& value : sb["targetIndex"])
                        if (value.is_number_integer())
                            start_behavior_target_index.push_back(value.get<int>());
                }
            }
            if (found->contains("endBehavior") &&
                (*found)["endBehavior"].is_object()) {
                const auto& eb = (*found)["endBehavior"];
                end_behavior_action = eb.value("action", std::string{});
                end_behavior_target_uuid = eb.value("targetUuid", std::string{});
                if (eb.contains("targetIndex") && eb["targetIndex"].is_array()) {
                    for (const auto& value : eb["targetIndex"])
                        if (value.is_number_integer())
                            end_behavior_target_index.push_back(value.get<int>());
                }
            }
            // Snapshot custom actions for the sequencer to dispatch.
            if (found->contains("customActions") &&
                (*found)["customActions"].is_array()) {
                for (const auto& ca : (*found)["customActions"]) {
                    if (!ca.is_object() || !ca.contains("action")) continue;
                    ScheduledCustomAction sca;
                    sca.time_point = ca.value("timePoint", 0.0);
                    sca.action     = ca["action"];
                    custom_actions_snapshot.push_back(std::move(sca));
                }
            }
        }
        if (start_behavior_action == "play-next") {
            std::function<bool(const json&)> find_next = [&](const json& arr) {
                if (!arr.is_array()) return false;
                for (std::size_t i = 0; i < arr.size(); ++i) {
                    if (!arr[i].is_object()) continue;
                    if (arr[i].value("uuid", std::string{}) == uuid) {
                        if (i + 1 < arr.size() && arr[i + 1].is_object())
                            start_behavior_next_uuid = arr[i + 1].value("uuid", std::string{});
                        return true;
                    }
                    if (arr[i].value("type", std::string{}) == "group" &&
                        arr[i].contains("children") && find_next(arr[i]["children"]))
                        return true;
                }
                return false;
            };
            if (doc.contains("items")) find_next(doc["items"]);
        }

        // Collect every cue id except this one.
        for (auto& [_, c] : cues_) {
            if (c.id == target_cue) continue;
            other_cues.push_back(c.id);
        }
        if (ducking_mode == "stop-all") {
            for (const auto& [item_uuid, cue] : item_uuid_to_cue_)
                item_uuids_by_cue.emplace(cue.value, item_uuid);
        }
    }

    // Playback moving somewhere the server's own guess didn't predict drops a
    // stale auto-arming — the clients then fall back to the "Up Next" derived
    // from what is actually on air (e.g. the group child that follows the one
    // just started) instead of the item armed before the operator jumped. An
    // arming the OPERATOR made is left alone: they chose it and GO must still
    // honour it. QuickPlay items are excluded: firing an SFX pad is not
    // "moving the playlist", and blanking the arming there would leave GO with
    // nothing to fire until the next cue ended.
    const auto drop_stale_auto_arming = [&] {
        bool stale = false;
        {
            std::lock_guard lock{mutex_};
            if (!quick_play && !next_item_override_.empty() &&
                !next_item_override_manual_ &&
                next_item_override_ != uuid) {
                std::function<bool(const json&)> in_playlist = [&](const json& arr) -> bool {
                    if (!arr.is_array()) return false;
                    for (const auto& it : arr) {
                        if (!it.is_object()) continue;
                        if (it.value("uuid", std::string{}) == uuid) return true;
                        if (it.value("type", std::string{}) == "group" &&
                            it.contains("children") && in_playlist(it["children"])) return true;
                    }
                    return false;
                };
                stale = document_.contains("items") && in_playlist(document_["items"]);
            }
        }
        if (stale) (void)set_next_item_override("", /*manual=*/false);
    };
    // Stamp the item with a monotonic trigger sequence. Control surfaces read
    // this back from the state summary to answer "what did the operator fire
    // LAST?" — with several cues on air (a bed under a stinger, say), document
    // order is the wrong answer for a "currently playing" display, and GO
    // continues from the cue fired last.
    const auto stamp_fired = [&] {
        std::lock_guard lock{mutex_};
        item_trigger_seq_[uuid] = ++trigger_seq_counter_;
    };

    // A start aimed at a cue already on air carries on the pass in progress
    // (prime() and play() leave a sounding cue where it is); only a QuickPlay
    // set to Restart starts over. Its automation stays as it is: registering
    // it afresh would fire again the custom actions and Start Next it has
    // already passed, and re-run its start actions. A paused cue resumes.
    const auto sounding_at_start = [&] {
        const auto pi = engine_.find_cue(target_cue);
        return pi ? pi->stats().transport : audio::TransportState::Stopped;
    }();
    const bool continues_pass = phase == ItemPlayPhase::Immediate && !quick_play_restarts &&
                                sounding_at_start != audio::TransportState::Stopped;
    if (continues_pass && sounding_at_start != audio::TransportState::FadingOut) {
        bool registered = false;
        {
            std::lock_guard slock{sequencer_mutex_};
            registered = std::any_of(sequenced_items_.begin(), sequenced_items_.end(),
                                     [&](const SequencedItem& x) { return x.uuid == uuid; });
        }
        if (registered) {
            if (sounding_at_start == audio::TransportState::Paused) {
                if (const auto pi = engine_.find_cue(target_cue)) pi->resume();
            }
            stamp_fired();
            drop_stale_auto_arming();
            return intent == playback_intent_revision_ && generation == document_generation_;
        }
    }
    if (!preparing && !buffered) cancel_prepared_follows(uuid);

    if (phase == ItemPlayPhase::Prepare) {
        const auto cue = engine_.find_cue(target_cue);
        if (!cue || cue->stats().transport != audio::TransportState::Stopped) return false;
    }

    // Look up file duration for sequencer scheduling (from CueMeta).
    double file_duration = 0.0;
    {
        std::lock_guard lock{mutex_};
        auto cm_it = cues_.find(target_cue.value);
        if (cm_it != cues_.end()) file_duration = cm_it->second.duration_seconds;
    }
    const auto playback = engine_.find_cue(target_cue);
    if (playback && playback->duration_frames() > 0)
        file_duration = static_cast<double>(playback->duration_frames()) / playback->desc().mix_sample_rate;

    const double effective_end = out_point > in_point ? out_point : file_duration;
    const double play_start = std::isfinite(start_position_override_sec) &&
                              start_position_override_sec >= 0.0
        ? std::clamp(start_position_override_sec, in_point,
                     std::max(in_point, effective_end))
        : in_point;

    const auto reject_preparation = [&](const char* message =
        "Media could not be prepared at the requested In point. Check the file and trim range.") {
        if (buffered) return false;
        std::function<void(const json&)> cb;
        { std::lock_guard lock{mutex_}; cb = ui_state_broadcaster_; }
        if (cb) cb(json{{"type", "playback_error"}, {"code", "cue_prepare_failed"},
            {"item_uuid", uuid}, {"cue_id", target_cue.value},
            {"message", message}});
        return false;
    };
    if (!playback || playback->failed_read_pending() || !std::isfinite(in_point) || in_point < 0.0 ||
        !std::isfinite(out_point) || out_point < 0.0 || (out_point > 0.0 && out_point <= in_point) ||
        (file_duration > 0.0 && play_start >= std::min(effective_end, file_duration))) return reject_preparation();
    if (phase == ItemPlayPhase::Validate) return true;
    const auto current = [&] {
        if (intent != playback_intent_revision_ || generation != document_generation_ ||
            item_to_cue_id(uuid) != std::optional<audio::CueId>{target_cue}) return false;
        bool unchanged = false;
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](json& item, const std::string&) {
            if (item.value("uuid", std::string{}) == uuid) unchanged = item == item_snapshot;
        });
        return unchanged;
    };
    std::unique_lock<std::mutex> ownership;
    if (phase != ItemPlayPhase::AlreadyStarted) {
        ownership = std::unique_lock{playback->preparation_mutex(), std::try_to_lock};
        if (buffered && (!ownership.owns_lock() || !playback->has_buffered_start(play_start))) return false;
        if (!ownership.owns_lock())
            return reject_preparation("This cue is busy preparing media or applying an edit. Use a ready cue or retry when it finishes.");
        if (!buffered) {
            lifecycle_lock.unlock();
            playback->set_out_point_seconds(out_point > 0.0 ? out_point : 0.0);
            playback->set_loop(end_behavior_action == "loop", in_point);
            // A QuickPlay set to Restart that is started again while it runs
            // starts over from its In point; prime() and play() would leave
            // it playing where it is.
            if (quick_play_restarts && phase == ItemPlayPhase::Immediate &&
                playback->stats().transport != audio::TransportState::Stopped)
                playback->seek_seconds(play_start);
            const auto prime_started = std::chrono::steady_clock::now();
            const bool primed = playback->prime(2.0, play_start);
            lifecycle_lock.lock();
            if (!current()) return false;
            if (!primed) return reject_preparation();
            // Storage that answered only after the operator had given up on
            // this start (the client stops waiting at 2.5 s) must not start
            // the cue now, late, perhaps after another GO.
            if (std::chrono::steady_clock::now() - prime_started > kLateCueStart)
                return reject_preparation("The media took too long to read, so the cue was not started late. Check the drive it plays from.");
            ownership.unlock();
        }
    }
    // Resolve the requested audience output before ducking/stopping another
    // cue. A failed selection must leave the current show playing as it was.
    // AlreadyStarted keeps its prepared topology continuously connected.
    if (phase != ItemPlayPhase::AlreadyStarted) {
        const auto default_output = [&] {
            std::lock_guard lock{mutex_};
            const auto settings = document_.find("settings");
            if (settings != document_.end() && settings->is_object()) {
                const auto output = settings->find("defaultOutputDevice");
                if (output != settings->end() && output->is_string()) return output->get<std::string>();
            }
            return std::string{};
        };
        // A cue with its own output plays there; every other cue plays through
        // Main, which is on the output chosen in Settings or the system default.
        const auto program_output = default_output();
        const auto output_is_current = [&] {
            return current() && (!device_override.empty() || default_output() == program_output);
        };
        if (!device_override.empty()) {
            const auto mixer = ensure_device_routing(device_override, buffered ? nullptr : &lifecycle_lock);
            if (!current()) return false;
            if (mixer.empty()) return buffered ? false : reject_output_selection(device_override, uuid);
            route_cue_to_mixer(target_cue, mixer);
        } else {
            {
                const auto mixer = buffered ? program_main_if_ready()
                                            : ensure_program_main(lifecycle_lock, output_is_current);
                if (!output_is_current()) return false;
                if (mixer.empty())
                    return buffered ? false : reject_output_selection(
                        program_output.empty() ? std::string{"System Default"} : program_output, uuid);
                route_cue_to_mixer(target_cue, mixer);
            }
        }
        if (playback->ltc_enabled()) {
            apply_ltc_device_routing(target_cue, buffered ? nullptr : &lifecycle_lock);
            if (!output_is_current()) return false;
        }
    }

    if (preparing) return true;
    if (phase == ItemPlayPhase::Buffered) {
        const auto saved_fade = playback->desc().fade_in_duration;
        if (fade_in_override_sec >= 0.0)
            playback->set_fade_in(std::chrono::milliseconds{static_cast<long long>(fade_in_override_sec * 1000.0)});
        const auto revision = playback->prepare_start();
        const bool started = playback->start_prepared_rt(revision);
        if (fade_in_override_sec >= 0.0) playback->set_fade_in(saved_fade);
        if (!started) return false;
        cancel_prepared_follows(uuid);
        ownership.unlock();
    }

    // Replay is a fresh runtime instance of the saved cue behavior. Cancel any
    // pending one-shot continuation (and all other stale sequencing state)
    // before touching the PlaybackItem so a concurrent natural end cannot
    // advance the old play after the operator has replayed it.
    std::optional<SequencedItem> replayed_item;
    detail::PlaybackGenerationFence::Generation playback_generation{};
    if (!preparing) {
        std::lock_guard slock{sequencer_mutex_};
        auto it = std::find_if(
            sequenced_items_.begin(), sequenced_items_.end(),
            [&](const SequencedItem& item) { return item.uuid == uuid; });
        if (it != sequenced_items_.end()) {
            replayed_item = std::move(*it);
            sequenced_items_.erase(it);
        }
        playback_generation = playback_generations_.begin(uuid);
    }
    if (replayed_item) release_duck_owners(*replayed_item);

    std::vector<DuckedEntry> ducks_made;

    // Apply ducking to other cues before triggering the new one.
    if (!preparing && ducking_mode == "stop-all") {
        const auto fade_ms = std::chrono::milliseconds{
            static_cast<long long>(std::max(fade_out_dur, 0.0) * 1000.0)};
        for (auto& cid : other_cues) {
            // Crossfade: don't touch the outgoing cue — the sequencer already
            // started its engine-owned fade-out. Stopping it here would (since
            // it's FadingOut) route through stop_now() and hard-cut it.
            if (!exclude_from_ducking.empty() && cid == exclude_from_ducking) continue;
            if (auto pi = engine_.find_cue(cid)) {
                const auto prev_fade = pi->desc().fade_out_duration;
                pi->set_fade_out(fade_ms);
                if (const auto item = item_uuids_by_cue.find(cid.value); item != item_uuids_by_cue.end())
                    (void)stop_item(item->second, uuid);
                else
                    pi->stop();
                pi->set_fade_out(prev_fade);
            }
        }
    } else if (!preparing && ducking_mode == "duck-others") {
        const float lin = std::clamp(duck_level, 0.0f, 1.0f);
        for (auto& cid : other_cues) {
            if (!exclude_from_ducking.empty() && cid == exclude_from_ducking) continue;
            if (!engine_.find_cue(cid)) continue;
            ducks_made.push_back({cid});
            apply_duck_owner(playback_generation, cid, lin,
                             duck_attack_sec, duck_release_sec);
        }
    }
    // "no-ducking" → do nothing.

    if (auto pi = engine_.find_cue(target_cue);
        pi && phase != ItemPlayPhase::AlreadyStarted && phase != ItemPlayPhase::Buffered) {
        // Crossfade-in: fade the incoming cue up over the crossfade window
        // instead of using its own play-fade. play() captures the fade
        // duration synchronously inside start_fade(), so restoring the stored
        // value immediately after doesn't disturb the in-flight fade.
        const bool override_fade = fade_in_override_sec >= 0.0;
        const auto saved_fade_in = pi->desc().fade_in_duration;
        if (override_fade) {
            pi->set_fade_in(std::chrono::milliseconds{
                static_cast<long long>(fade_in_override_sec * 1000.0)});
        }
        pi->play();
        if (override_fade) pi->set_fade_in(saved_fade_in);
    } else if (!pi) {
        engine_.play(target_cue);  // logs the "no cue" warning path
        return false;
    }

    stamp_fired();
    // A cue brought back up during its stop fade plays on from where it is:
    // what it already passed has run.
    const double pass_position = continues_pass && playback ? playback->stats().playhead_seconds : play_start;

    // Register with the sequencer so it can handle end-behaviour, crossfade,
    // and stop-fade autonomously — even when the client is disconnected.
    bool replaced_follow_override = false;
    {
        const bool looping = (end_behavior_action == "loop");
        // A looping cue plays forever (the audio thread seeks back to the
        // in-point on EOF/out-point). It must NOT arm the timing-based
        // auto-advance: otherwise, as the playhead nears effective_end, the
        // sequencer's crossfade/stop-fade triggers would fire and start the
        // *next* item — which is exactly the "loop behaves like play-next" bug.
        // effective_end = 0 disables all timing triggers while still letting
        // custom actions fire (they're checked before the effective_end gate).
        const double effective_end = looping
            ? 0.0
            : ((out_point > 0.0) ? out_point : file_duration);
        // Start Next supersedes crossfade — both would start the next item,
        // so arming them together would double-trigger it.
        const bool start_next_on =
            !looping && start_next_enabled && start_next_time > 0.0;
        SequencedItem si;
        si.uuid          = uuid;
        si.cue_id        = target_cue;
        si.playback_generation = playback_generation;
        si.crossfade_sec = (looping || start_next_on) ? 0.0 : crossfade_sec;
        si.stop_fade_sec = looping ? 0.0 : stop_fade_sec;
        si.start_next_time     = start_next_on ? start_next_time : 0.0;
        si.start_next_fade_sec = (start_next_on && start_next_fade_out)
                                     ? fade_out_dur : 0.0;
        si.effective_end = effective_end;
        si.end_frame = !looping && playback ? playback->end_frame() : 0;
        if (si.end_frame > 0)
            si.effective_end = static_cast<double>(si.end_frame) / playback->desc().mix_sample_rate;
        si.end_action        = end_behavior_action;
        si.goto_target_uuid  = end_behavior_target_uuid;
        si.goto_target_index = end_behavior_target_index;
        si.ducked        = std::move(ducks_made);
        si.duck_release_sec = duck_release_sec;
        si.custom_actions = std::move(custom_actions_snapshot);
        si.quick_play = quick_play;
        if (recovering || continues_pass) {
            const double from = recovering ? play_start : pass_position;
            for (auto& action : si.custom_actions)
                action.triggered = action.time_point <= from;
            si.start_next_triggered = si.start_next_time > 0.0 && si.start_next_time <= from;
            si.crossfade_triggered = si.crossfade_sec > 0.0 &&
                from >= effective_end - si.crossfade_sec;
            si.stop_fade_triggered = si.stop_fade_sec > 0.0 &&
                from >= effective_end - si.stop_fade_sec;
        }

        std::lock_guard slock{sequencer_mutex_};
        // Remove any prior sequencer entry for this item (re-play case).
        sequenced_items_.erase(
            std::remove_if(sequenced_items_.begin(), sequenced_items_.end(),
                           [&](const SequencedItem& x){
                               if (x.uuid != uuid) return false;
                               replaced_follow_override |= x.continue_armed || x.follow_suppressed;
                               return true;
                           }),
            sequenced_items_.end());
        sequenced_items_.push_back(std::move(si));
    }
    // Cue to Continue belongs to one pass; a replay starts from the saved ending.
    if (replaced_follow_override) broadcast_cue_follow(uuid, "");

    drop_stale_auto_arming();

    // Start actions run only after the primary Program cue was accepted, and
    // once per pass.
    std::string secondary;
    const bool start_requested = start_behavior_action == "play-next" ||
                                 start_behavior_action == "play-item" ||
                                 start_behavior_action == "play-index";
    if (start_behavior_action == "play-next") {
        secondary = start_behavior_next_uuid;
    } else if (start_behavior_action == "play-item") {
        secondary = start_behavior_target_uuid;
    } else if (start_behavior_action == "play-index" &&
               !start_behavior_target_index.empty()) {
        std::lock_guard lock{mutex_};
        secondary = resolve_index_path_locked(start_behavior_target_index);
    }
    if (!recovering && !continues_pass && start_requested &&
        (secondary.empty() || !trigger_sequence_item(lifecycle_lock, uuid, secondary, -1.0, target_cue, false, buffered))) {
        if (intent != playback_intent_revision_ || generation != document_generation_) return false;
        Logger::warn("START BEHAVIOUR: secondary item '{}' was not ready; "
                     "primary '{}' remains playing", secondary, uuid);
        std::function<void(const json&)> cb;
        {
            std::lock_guard lock{mutex_};
            cb = ui_state_broadcaster_;
        }
        if (cb) cb(json{{"type", "playback_error"},
                        {"code", "sequence_target_invalid"},
                        {"message", "Start action target was unavailable or cyclic"},
                        {"item_uuid", uuid}, {"target_uuid", secondary}});
    }
    return intent == playback_intent_revision_ && generation == document_generation_;
  } catch (const std::exception& e) {
    Logger::error("ProjectState::play_item('{}') failed: {}", uuid, e.what());
    return false;
  }
}

bool ProjectState::stop_item(const std::string& uuid, const std::string& replacement_uuid) {
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    if (replacement_uuid.empty()) ++playback_intent_revision_;
    cancel_prepared_follows(uuid);
    if (replacement_uuid.empty()) cancel_group_runs_for_item(uuid);
    else (void)prepare_group_sequence_transition(uuid, replacement_uuid);
    if (active_link_contains(uuid) && !active_card_uuid_.empty())
        return stop_card_item(active_card_uuid_);
    if (stop_card_item(uuid)) return true;
    audio::CueId cue;
    {
        std::lock_guard lock{mutex_};
        auto it = item_uuid_to_cue_.find(uuid);
        if (it == item_uuid_to_cue_.end()) return false;
        cue = it->second;
    }
    std::optional<SequencedItem> stopped_item;
    {
        std::lock_guard slock{sequencer_mutex_};
        playback_generations_.cancel(uuid);
        auto it = std::find_if(sequenced_items_.begin(), sequenced_items_.end(),
                               [&](const SequencedItem& si){ return si.uuid == uuid; });
        if (it != sequenced_items_.end()) {
            stopped_item = std::move(*it);
            sequenced_items_.erase(it);
        }
    }
    if (stopped_item) release_duck_owners(*stopped_item);
    engine_.stop(cue);
    if (replacement_uuid.empty()) arm_next_after_stop(uuid, /*was_manual=*/true);
    return true;
}

bool ProjectState::set_item_paused(const std::string& uuid, bool paused,
                                   std::optional<std::uint64_t> expected_stop_revision) {
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    if (expected_stop_revision && *expected_stop_revision != stop_revision()) return false;
    ++playback_intent_revision_;
    const auto id = item_to_cue_id(uuid);
    const auto cue = id ? engine_.find_cue(*id) : nullptr;
    if (!cue) return false;
    if (paused) cue->pause(); else cue->resume();
    return true;
}

bool ProjectState::cue_to_continue(const std::string& uuid,
                                   std::optional<std::uint64_t> expected_stop_revision) {
    std::lock_guard preparation_lock{playback_preparation_mutex_};
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    if (uuid.empty() || (expected_stop_revision && *expected_stop_revision != stop_revision())) return false;

    bool quick_play = false;
    std::string target_uuid;
    {
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](json& item, const std::string&) {
            if (item.value("uuid", std::string{}) == uuid) quick_play = is_quick_play_cue(item);
        });
        if (!quick_play) target_uuid = resolve_loop_continuation_target_locked(uuid);
    }
    if (quick_play && play_next_playlist_target(uuid).empty()) return false;

    audio::CueId cue_id;
    bool looping = false;
    {
        std::lock_guard slock{sequencer_mutex_};
        const auto it = std::find_if(
            sequenced_items_.begin(), sequenced_items_.end(),
            [&](const SequencedItem& item) { return item.uuid == uuid; });
        if (it == sequenced_items_.end() || (!quick_play && it->end_action != "loop") ||
            it->continue_armed) return false;
        cue_id = it->cue_id;
        looping = it->end_action == "loop";
    }

    const auto cue = engine_.find_cue(cue_id);
    if (!cue) return false;
    std::unique_lock ownership{cue->preparation_mutex(), std::try_to_lock};
    if (!ownership.owns_lock()) return false;
    const auto transport = cue->stats().transport;
    if (transport != audio::TransportState::Playing &&
        transport != audio::TransportState::FadingIn &&
        transport != audio::TransportState::Paused) return false;

    {
        std::lock_guard slock{sequencer_mutex_};
        const auto it = std::find_if(
            sequenced_items_.begin(), sequenced_items_.end(),
            [&](const SequencedItem& item) {
                return item.uuid == uuid && item.cue_id == cue_id;
            });
        if (it == sequenced_items_.end() || it->continue_armed || it->start_next_triggered ||
            it->crossfade_triggered) return false;
        if (it->prepared_follow) {
            using FollowState = audio::PreparedFollow::State;
            auto status = FollowState::Armed;
            if (!it->prepared_follow->status.compare_exchange_strong(
                    status, FollowState::Cancelled, std::memory_order_acq_rel) &&
                status != FollowState::Cancelled) return false;
        }
        // Publish the runtime decision before disabling the decoder loop. Once
        // looping is off, the decode worker may produce NaturalEnd immediately.
        it->continue_target_uuid = target_uuid;
        it->continue_armed = true;
        it->continue_to_play_next = quick_play;
        it->follow_suppressed = false;
        // Kept so un-arming can hand the pass back its own timing.
        it->follow_saved_crossfade_sec = it->crossfade_sec;
        it->follow_saved_start_next_time = it->start_next_time;
        it->follow_saved_start_next_fade_sec = it->start_next_fade_sec;
        it->crossfade_sec = 0.0;
        it->start_next_time = 0.0;
        it->start_next_fade_sec = 0.0;
    }

    // set_loop flushes stale read-ahead and seeks the decoder back to the
    // audible playhead. It runs on this control thread, never the audio callback.
    if (looping) {
        lifecycle_lock.unlock();
        cue->set_loop(false);
    }
    Logger::playback("CUE TO CONTINUE: item '{}' target='{}'", uuid,
                     target_uuid);
    return true;
}

void ProjectState::broadcast_cue_follow(const std::string& uuid, const char* follow) {
    std::function<void(const json&)> cb;
    {
        std::lock_guard lock{mutex_};
        cb = ui_state_broadcaster_;
    }
    if (cb) cb(json{{"type", "doc_patch"}, {"op", "cue_follow_set"},
                    {"itemUuid", uuid}, {"follow", follow}});
}

std::string ProjectState::cue_follow_state(const std::string& uuid) {
    std::lock_guard slock{sequencer_mutex_};
    for (const auto& item : sequenced_items_) {
        if (item.uuid != uuid) continue;
        if (item.continue_armed) return "armed";
        if (item.follow_suppressed) return "suppressed";
    }
    return {};
}

bool ProjectState::set_cue_follow(const std::string& uuid, bool follow,
                                  std::optional<std::uint64_t> expected_stop_revision) {
    if (uuid.empty()) return false;

    // A QuickPlay saved with Play Next already follows without being armed.
    bool authored_follow = false;
    double in_point = 0.0;
    {
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](json& item, const std::string&) {
            if (item.value("uuid", std::string{}) != uuid) return;
            authored_follow = is_quick_play_cue(item) && item.contains("endBehavior") &&
                item["endBehavior"].is_object() &&
                item["endBehavior"].value("action", std::string{}) == "next";
            in_point = json_get_or(item, "inPoint", 0.0);
        });
    }

    enum class Change { None, Arm, Unarmed, Suppressed, Unsuppressed };
    auto change = Change::None;
    std::shared_ptr<audio::PlaybackItem> restore_loop;
    {
        std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
        if (expected_stop_revision && *expected_stop_revision != stop_revision()) return false;
        std::lock_guard slock{sequencer_mutex_};
        const auto it = std::find_if(
            sequenced_items_.begin(), sequenced_items_.end(),
            [&](const SequencedItem& item) { return item.uuid == uuid; });
        if (it == sequenced_items_.end()) return false;
        const auto restore_timing = [&] {
            it->crossfade_sec = it->follow_saved_crossfade_sec;
            it->start_next_time = it->follow_saved_start_next_time;
            it->start_next_fade_sec = it->follow_saved_start_next_fade_sec;
        };
        if (follow) {
            if (it->follow_suppressed) {
                it->follow_suppressed = false;
                restore_timing();
                change = Change::Unsuppressed;
            } else if (!it->continue_armed && !authored_follow) {
                change = Change::Arm;
            }
        } else if (it->continue_armed) {
            it->continue_armed = false;
            it->continue_to_play_next = false;
            it->continue_target_uuid.clear();
            restore_timing();
            // Arming switched the decoder loop off; give a saved Loop back.
            if (it->end_action == "loop") restore_loop = engine_.find_cue(it->cue_id);
            change = Change::Unarmed;
        } else if (authored_follow && !it->follow_suppressed) {
            it->follow_suppressed = true;
            it->follow_saved_crossfade_sec = it->crossfade_sec;
            it->follow_saved_start_next_time = it->start_next_time;
            it->follow_saved_start_next_fade_sec = it->start_next_fade_sec;
            it->crossfade_sec = 0.0;
            it->start_next_time = 0.0;
            it->start_next_fade_sec = 0.0;
            change = Change::Suppressed;
        }
    }

    switch (change) {
    case Change::None:
        return true;
    case Change::Arm:
        if (!cue_to_continue(uuid, expected_stop_revision)) return false;
        broadcast_cue_follow(uuid, "armed");
        return true;
    case Change::Unarmed:
        // Like arming, this reseeks the decoder on the control thread with no
        // project or sequencer lock held.
        if (restore_loop) restore_loop->set_loop(true, in_point);
        Logger::playback("CUE TO CONTINUE cancelled: item '{}'", uuid);
        broadcast_cue_follow(uuid, "");
        return true;
    case Change::Suppressed:
        Logger::playback("PLAY NEXT cancelled for this pass: item '{}'", uuid);
        broadcast_cue_follow(uuid, "suppressed");
        return true;
    case Change::Unsuppressed:
        Logger::playback("PLAY NEXT restored for this pass: item '{}'", uuid);
        broadcast_cue_follow(uuid, "");
        return true;
    }
    return false;
}

std::optional<std::string> ProjectState::quick_play_advance_target(const std::string& source_uuid) {
    {
        bool quick_play = false;
        std::string action;
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](json& item, const std::string&) {
            if (item.value("uuid", std::string{}) != source_uuid) return;
            quick_play = is_quick_play_cue(item);
            if (item.contains("endBehavior") && item["endBehavior"].is_object())
                action = item["endBehavior"].value("action", std::string{});
        });
        if (!quick_play) return std::nullopt;
        // Go to Item / Go to Index keep their authored target. Loop, Nothing
        // and anything unrecognised resolve to no follow at all.
        if (action != "next") return resolve_next_item_locked(source_uuid);
    }
    // Play Next: whatever GO would start right now. state_summary() takes
    // mutex_ itself, so it runs after the lock above is released.
    return play_next_playlist_target(source_uuid);
}

std::string ProjectState::play_next_playlist_target(const std::string& source_uuid) {
    const auto next = state_summary()["next"];
    if (!next.is_object() || !next.contains("index")) return {};
    const auto target = next.value("itemUuid", std::string{});
    return target == source_uuid ? std::string{} : target;
}

void ProjectState::stop_all_cues(std::optional<long long> fade_ms) {
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    ++stop_revision_;
    ++playback_intent_revision_;
    ++preview_intent_revision_;
    cancel_prepared_follows();
    long long resolved_ms;
    if (fade_ms.has_value()) {
        resolved_ms = std::max<long long>(0, *fade_ms);
    } else {
        // Project-wide default fade for the Stop All button (default 1000 ms).
        long long setting_ms = 1000;
        {
            std::lock_guard lock{mutex_};
            if (document_.contains("settings") && document_["settings"].is_object()) {
                const auto& s = document_["settings"];
                if (s.contains("stopAllFadeMs") && s["stopAllFadeMs"].is_number())
                    setting_ms = static_cast<long long>(s["stopAllFadeMs"].get<double>());
            }
        }
        resolved_ms = std::max<long long>(0, setting_ms);
    }
    std::vector<SequencedItem> stopped_items;
    {
        std::lock_guard slock{sequencer_mutex_};
        playback_generations_.cancel_all();
        group_runs_.clear();
        stopped_items = std::move(sequenced_items_);
        sequenced_items_.clear();
    }
    for (const auto& item : stopped_items) release_duck_owners(item);
    // Global fade always wins over any per-track fade-out (force_fade = true).
    engine_.stop_all(std::chrono::milliseconds{resolved_ms}, /*force_fade=*/true);
    (void)stop_card_item(active_card_uuid());
}

bool ProjectState::set_next_item_override(const std::string& uuid, bool manual) {
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    std::function<void(const std::string&)> cb;
    {
        std::lock_guard lock{mutex_};
        // Automatic updates cannot replace, clear, or demote an operator's
        // choice. Explicit consumption after a successful trigger clears it
        // through the manual path below, just as GO does.
        if (!manual && next_item_override_manual_ && !next_item_override_.empty()) return false;
        if (!uuid.empty()) {
            bool exists = false;
            for_each_item(document_, [&](json& item, const std::string&) {
                if (item.value("uuid", std::string{}) == uuid) exists = true;
            });
            if (!exists) return false;
        }
        const bool same = next_item_override_ == uuid && !next_item_for_go_only_;
        next_item_override_        = uuid;
        next_item_override_manual_ = uuid.empty() ? false : manual;
        next_item_for_go_only_     = false;
        if (same) return true;
        cb = next_item_broadcaster_;
    }
    cancel_prepared_follows();
    if (manual && !uuid.empty()) {
        std::vector<std::string> finishing_groups;
        {
            std::lock_guard lock{sequencer_mutex_};
            for (const auto& run : group_runs_)
                if (run.end_action == "next") finishing_groups.push_back(run.group_uuid);
        }
        if (std::any_of(finishing_groups.begin(), finishing_groups.end(), [&](const auto& source) {
            return !music_backup_for(source).empty();
        })) prepare_music_target(uuid);
    }
    if (cb) cb(uuid);
    return true;
}

void ProjectState::set_next_item_broadcaster(std::function<void(const std::string&)> cb) {
    std::lock_guard lock{mutex_};
    next_item_broadcaster_ = std::move(cb);
}

std::string ProjectState::next_item_override() const {
    std::lock_guard lock{mutex_};
    return next_item_override_;
}

// ---------------------------------------------------------------------------
// Show-control surface: selection, Show Mode and locale. Server-owned so every
// client and control surface renders the same operator state. Each setter
// broadcasts outside the lock (the broadcaster re-enters the network layer,
// which must never happen while holding mutex_) and only when the value
// actually changed, so a client echoing a patch back can't loop.
// ---------------------------------------------------------------------------
void ProjectState::set_ui_state_broadcaster(std::function<void(const json&)> cb) {
    std::lock_guard lock{mutex_};
    ui_state_broadcaster_ = std::move(cb);
}

std::string ProjectState::selected_item_uuid() const {
    std::lock_guard lock{mutex_};
    return selected_item_uuid_;
}

bool ProjectState::set_selected_item(const std::string& uuid) {
    std::function<void(const json&)> cb;
    {
        std::lock_guard lock{mutex_};
        if (selected_item_uuid_ == uuid) return false;
        selected_item_uuid_ = uuid;
        cb = ui_state_broadcaster_;
    }
    if (cb) cb(json{{"type", "doc_patch"}, {"op", "selection_changed"}, {"itemUuid", uuid}});
    return true;
}

std::string ProjectState::step_selection(int delta,
                                         const std::vector<std::string>& anchor_candidates) {
    std::string target;
    {
        std::lock_guard lock{mutex_};
        const auto flat = flat_item_uuids_locked();
        if (flat.empty()) return {};

        auto it = std::find(flat.begin(), flat.end(), selected_item_uuid_);
        bool have_position = !selected_item_uuid_.empty() && it != flat.end();

        // Nothing selected (or a selection that no longer exists — the item was
        // deleted by another client). If the caller handed us anchors — the
        // items currently playing — step from the furthest one down the
        // playlist: an operator who has been firing cues without touching the
        // selection means "carry on from what I'm hearing", not "jump back to
        // the top of the show".
        if (!have_position && !anchor_candidates.empty()) {
            for (const auto& uuid : anchor_candidates) {
                auto anchor = std::find(flat.begin(), flat.end(), uuid);
                if (anchor == flat.end()) continue;
                if (!have_position || anchor > it) { it = anchor; have_position = true; }
            }
        }

        if (!have_position) {
            // No selection and nothing playing: start at the top.
            target = flat.front();
        } else {
            const auto idx = static_cast<long long>(std::distance(flat.begin(), it));
            const auto last = static_cast<long long>(flat.size()) - 1;
            // Clamp at both ends — the same "stop at the edge" behaviour as the
            // client's arrow keys. Wrapping would risk a blind operator holding
            // a button and silently landing back at the top of the show.
            target = flat[static_cast<std::size_t>(std::clamp(idx + delta, 0LL, last))];
        }
    }
    set_selected_item(target);
    return target;
}

bool ProjectState::show_mode() const {
    std::lock_guard lock{mutex_};
    return show_mode_;
}

void ProjectState::set_show_mode(bool enabled) {
    std::function<void(const json&)> cb;
    {
        std::lock_guard lock{mutex_};
        if (show_mode_ == enabled) return;
        show_mode_ = enabled;
        cb = ui_state_broadcaster_;
    }
    if (cb) cb(json{{"type", "doc_patch"}, {"op", "show_mode_changed"}, {"enabled", enabled}});
}

bool ProjectState::toggle_show_mode() {
    bool result;
    std::function<void(const json&)> cb;
    {
        std::lock_guard lock{mutex_};
        show_mode_ = !show_mode_;
        result = show_mode_;
        cb = ui_state_broadcaster_;
    }
    if (cb) cb(json{{"type", "doc_patch"}, {"op", "show_mode_changed"}, {"enabled", result}});
    return result;
}

std::string ProjectState::ui_locale() const {
    std::lock_guard lock{mutex_};
    return ui_locale_;
}

void ProjectState::set_ui_locale(const std::string& code) {
    std::function<void(const json&)> cb;
    {
        std::lock_guard lock{mutex_};
        if (code.empty() || ui_locale_ == code) return;
        ui_locale_ = code;
        cb = ui_state_broadcaster_;
    }
    if (cb) cb(json{{"type", "doc_patch"}, {"op", "locale_changed"}, {"locale", code}});
}

// ---------------------------------------------------------------------------
// External-control surface (Bitfocus Companion, custom remotes).
// ---------------------------------------------------------------------------
static const char* transport_state_name(audio::TransportState t) {
    switch (t) {
        case audio::TransportState::Playing:   return "playing";
        case audio::TransportState::FadingIn:  return "fading_in";
        case audio::TransportState::FadingOut: return "fading_out";
        case audio::TransportState::Paused:    return "paused";
        default:                               return "stopped";
    }
}

json ProjectState::state_summary() const {
    // Doc-derived facts are snapshotted under mutex_ first; engine transport
    // is read afterwards (engine calls take their own locks) and the auto
    // "Up Next" derivation re-acquires mutex_ at the end. Never call into the
    // engine while holding mutex_ from here — play_item does the same dance.
    struct ItemFacts {
        std::string      name;
        std::string      color;            // "#RRGGBB" as authored in the client
        std::string      type;             // "audio" | "group" | "action"
        double           duration  = 0.0;  // full-file seconds (0 = unknown)
        double           in_point  = 0.0;
        double           out_point = 0.0;  // 0 = play to end
        std::vector<int> index;            // playlist index path; empty for QuickPlay items
    };
    std::unordered_map<std::string, ItemFacts> facts;
    // uuid → (cue, duration from decode metadata)
    std::vector<std::tuple<std::string, audio::CueId, double>> cue_pairs;
    std::string override_uuid;
    std::string active_card;
    std::string selected_uuid;
    bool        show_mode_now = false;
    std::string locale_now;
    std::unordered_map<std::string, long long> trigger_seq;
    json project_block;
    json slot_bindings = json::array();

    {
        std::lock_guard lock{mutex_};

        const std::size_t item_count =
            (document_.contains("items") && document_["items"].is_array())
                ? document_["items"].size() : 0;
        project_block = json{
            {"name",           document_.value("name", "")},
            {"itemCount",      item_count},
            {"hasOpenProject", item_count > 0 || !project_file_path_.empty()},
            {"audioLoading",   loading_audio_.load(std::memory_order_acquire)},
        };

        // Walk the playlist tree recording every item's display facts and its
        // index path — the same path /api/transport/play_index accepts.
        std::function<void(const json&, std::vector<int>&)> walk;
        walk = [&](const json& arr, std::vector<int>& path) {
            if (!arr.is_array()) return;
            for (int i = 0; i < static_cast<int>(arr.size()); ++i) {
                const auto& it = arr[i];
                if (!it.is_object()) continue;
                path.push_back(i);
                const std::string uuid = it.value("uuid", std::string{});
                if (!uuid.empty()) {
                    ItemFacts f;
                    f.name      = it.value("displayName", std::string{});
                    f.color     = it.value("color", std::string{});
                    f.type      = it.value("type",  std::string{});
                    f.duration  = it.value("duration", 0.0);
                    f.in_point  = it.value("inPoint",  0.0);
                    f.out_point = it.value("outPoint", 0.0);
                    f.index     = path;
                    if (f.type == "card" && it.contains("card") && it["card"].is_object()) {
                        const auto& card = it["card"];
                        if (card.contains("timers") && card["timers"].is_array() && !card["timers"].empty()) {
                            const auto& timer = card["timers"].front();
                            f.duration = timer.value("durationSeconds", 0.0);
                        }
                    }
                    facts.emplace(uuid, std::move(f));
                }
                if (it.value("type", std::string{}) == "group" &&
                    it.contains("children")) {
                    walk(it["children"], path);
                }
                path.pop_back();
            }
        };
        std::vector<int> path;
        if (document_.contains("items")) walk(document_["items"], path);

        // QuickPlay items live outside the playlist tree — record their names
        // so slot bindings resolve, but with no index path.
        if (document_.contains("quickPlayItems") && document_["quickPlayItems"].is_array()) {
            for (const auto& it : document_["quickPlayItems"]) {
                if (!it.is_object()) continue;
                const std::string uuid = it.value("uuid", std::string{});
                if (uuid.empty() || facts.count(uuid)) continue;
                ItemFacts f;
                f.name      = it.value("displayName", std::string{});
                f.color     = it.value("color", std::string{});
                f.type      = it.value("type",  std::string{});
                f.duration  = it.value("duration", 0.0);
                f.in_point  = it.value("inPoint",  0.0);
                f.out_point = it.value("outPoint", 0.0);
                facts.emplace(uuid, std::move(f));
            }
        }

        cue_pairs.reserve(item_uuid_to_cue_.size());
        for (const auto& [uuid, cue] : item_uuid_to_cue_) {
            double duration = 0.0;
            if (auto it = cues_.find(cue.value); it != cues_.end())
                duration = it->second.duration_seconds;
            cue_pairs.emplace_back(uuid, cue, duration);
        }

        override_uuid = next_item_override_;
        active_card   = active_card_uuid_;
        selected_uuid = selected_item_uuid_;
        show_mode_now = show_mode_;
        locale_now    = ui_locale_;
        trigger_seq   = item_trigger_seq_;

        if (document_.contains("quickPlaySlots") && document_["quickPlaySlots"].is_array()) {
            for (const auto& c : document_["quickPlaySlots"]) {
                if (c.is_object()) slot_bindings.push_back(c);
            }
        }
    }

    // Engine pass: which cues are on air, and where are their playheads.
    struct OnAir {
        std::string           uuid;
        std::string           cue_id;
        audio::TransportState transport;
        double                playhead = 0.0;
        double                duration = 0.0;
    };
    std::vector<OnAir> on_air;
    for (const auto& [uuid, cue, duration] : cue_pairs) {
        auto pi = engine_.find_cue(cue);
        if (!pi) continue;
        const auto s = pi->stats();
        if (s.transport == audio::TransportState::Stopped) continue;
        on_air.push_back(OnAir{uuid, cue.value, s.transport, s.playhead_seconds, duration});
    }
    // A played card is an active cue too, despite having no audio engine item.
    if (!active_card.empty() && facts.count(active_card)) {
        on_air.push_back(OnAir{active_card, "", audio::TransportState::Playing, 0.0, facts[active_card].duration});
    }
    // Document order (index path, lexicographic); QuickPlay items last.
    std::sort(on_air.begin(), on_air.end(), [&](const OnAir& a, const OnAir& b) {
        const auto& ia = facts[a.uuid].index;
        const auto& ib = facts[b.uuid].index;
        if (ia.empty() != ib.empty()) return ib.empty();
        return ia < ib;
    });

    json playing = json::array();
    for (const auto& e : on_air) {
        const auto& f = facts[e.uuid];
        // Effective bounds honour inPoint / outPoint trims the same way the
        // client's transport display does.
        const double duration  = (f.duration > 0.0) ? f.duration : e.duration;
        const double end       = (f.out_point > f.in_point) ? f.out_point
                                : (duration > 0.0 ? duration : e.playhead);
        const double elapsed   = std::max(0.0, e.playhead - f.in_point);
        const double eff_dur   = std::max(0.0, end - f.in_point);
        json entry{
            {"itemUuid",     e.uuid},
            {"cueId",        e.cue_id},
            {"name",         f.name},
            {"color",        f.color},
            {"transport",    transport_state_name(e.transport)},
            {"paused",       e.transport == audio::TransportState::Paused},
            {"playheadSec",  e.playhead},
            {"elapsedSec",   elapsed},
            {"durationSec",  eff_dur},
            {"remainingSec", std::max(0.0, eff_dur - elapsed)},
        };
        if (!f.index.empty()) entry["index"] = f.index;
        // Firing order, so a control surface can show the cue the operator
        // triggered last rather than the topmost one in the playlist.
        if (auto ts = trigger_seq.find(e.uuid); ts != trigger_seq.end())
            entry["triggerSeq"] = ts->second;
        playing.push_back(std::move(entry));
    }

    // Effective "Up Next": explicit arming, then the on-air cue's successor,
    // then the first playable playlist cue only while completely idle.
    // GO consumes this same target; idle fallback is not an EOF auto-cue rule.
    std::string next_uuid   = override_uuid;
    std::string next_source = next_uuid.empty() ? "" : "override";
    if (next_uuid.empty() && !on_air.empty()) {
        // GO continues from the cue fired last: a stinger fired under a bed
        // moves the operator's place to after the stinger.
        auto by_firing = on_air;
        std::stable_sort(by_firing.begin(), by_firing.end(), [&](const OnAir& a, const OnAir& b) {
            const auto ta = trigger_seq.find(a.uuid);
            const auto tb = trigger_seq.find(b.uuid);
            return (ta == trigger_seq.end() ? 0LL : ta->second) > (tb == trigger_seq.end() ? 0LL : tb->second);
        });
        std::lock_guard lock{mutex_};
        for (const auto& e : by_firing) {
            if (facts[e.uuid].index.empty()) continue; // QuickPlay cues have no playlist successor.
            const auto n = resolve_next_item_locked(e.uuid, /*manual_go=*/true);
            if (!n.empty()) { next_uuid = n; next_source = "auto"; break; }
        }
    }
    if (next_uuid.empty() && on_air.empty()) {
        std::lock_guard lock{mutex_};
        next_uuid = first_playable_item_uuid_locked();
        if (!next_uuid.empty()) next_source = "auto";
    }
    json next = nullptr;
    if (!next_uuid.empty()) {
        next = json{{"itemUuid", next_uuid}, {"source", next_source}};
        if (auto it = facts.find(next_uuid); it != facts.end()) {
            next["name"]  = it->second.name;
            next["color"] = it->second.color;
            next["type"]  = it->second.type;
            if (!it->second.index.empty()) next["index"] = it->second.index;
        }
    }

    // Selected playlist item. Reported even when the uuid has gone stale (the
    // item was deleted by another client) so a surface can tell "selection
    // points nowhere" apart from "nothing is selected".
    json selection = nullptr;
    if (!selected_uuid.empty()) {
        selection = json{{"itemUuid", selected_uuid}};
        if (auto it = facts.find(selected_uuid); it != facts.end()) {
            selection["name"]  = it->second.name;
            selection["color"] = it->second.color;
            selection["type"]  = it->second.type;
            if (!it->second.index.empty()) selection["index"] = it->second.index;
        }
        selection["onAir"] = std::any_of(on_air.begin(), on_air.end(),
                                         [&](const OnAir& e){ return e.uuid == selected_uuid; });
    }

    // QuickPlay slot bindings, decorated with the bound item's name, colour + live state.
    json quick_plays = json::array();
    for (const auto& c : slot_bindings) {
        const int slot = c.value("slot", -1);
        const std::string uuid = c.value("itemUuid", std::string{});
        if (slot < 0 || uuid.empty()) continue;
        json entry{{"slot", slot}, {"itemUuid", uuid}};
        if (auto it = facts.find(uuid); it != facts.end()) {
            entry["name"]  = it->second.name;
            entry["color"] = it->second.color;
        }
        entry["playing"] = std::any_of(on_air.begin(), on_air.end(),
                                       [&](const OnAir& e){ return e.uuid == uuid; });
        quick_plays.push_back(std::move(entry));
    }

    return json{
        {"project", std::move(project_block)},
        {"playing", std::move(playing)},
        {"next",    std::move(next)},
        {"active_card", active_card_uuid()},
        {"active_card_origin", active_card_origin()},
        {"active_card_trigger_seq", item_trigger_seq(active_card_uuid()).value_or(0)},
        {"selection", std::move(selection)},
        {"ui", json{
            {"showMode", show_mode_now},
            {"locale",   locale_now},
        }},
        {"master", json{
            {"gainDb",         engine_.master_gain_db()},
            {"limiterEnabled", engine_.limiter_enabled()},
        }},
        {"quickPlays", std::move(quick_plays)},
        {"preview", json{
            {"active",   !current_preview_item_uuid().empty()},
            {"itemUuid", current_preview_item_uuid()},
        }},
    };
}

std::string ProjectState::go(std::optional<std::uint64_t> expected_stop_revision) {
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    if (expected_stop_revision && *expected_stop_revision != stop_revision()) return {};
    const auto next = state_summary()["next"];
    const auto target = next.is_object() ? next.value("itemUuid", std::string{}) : std::string{};
    // Pressed again while that cue is still starting: the start under way stands.
    if (!target.empty() && item_starting(target)) return target;
    // Any other GO is the operator taking over, even with nothing to start
    // (it supersedes a pending crash recovery).
    ++playback_intent_revision_;
    if (target.empty()) return {};
    if (!trigger_item_impl(lifecycle_lock, target, -1.0, audio::CueId{}, false, {})) return {};
    if (next.value("source", std::string{}) == "override" && next_item_override() == target)
        (void)set_next_item_override("");
    return target;
}

std::string ProjectState::quick_play_slot_item_uuid(int slot) const {
    std::lock_guard lock{mutex_};
    if (!document_.contains("quickPlaySlots") || !document_["quickPlaySlots"].is_array())
        return {};
    for (const auto& c : document_["quickPlaySlots"]) {
        if (c.is_object() && c.value("slot", -1) == slot)
            return c.value("itemUuid", std::string{});
    }
    return {};
}

// Dispatch by item type: audio → play_item; group → walk startBehavior
// (play-first plays the first child recursively; play-all triggers every
// child). Mirrors the client's triggerGroup() so auto-next / Up Next
// override / goto-item behave consistently when the target is a group.
bool ProjectState::item_starting(const std::string& uuid) const {
    std::lock_guard lock{starting_items_mutex_};
    const auto it = starting_items_.find(uuid);
    // A start superseded since it began (Stop All, another cue) will not play.
    return it != starting_items_.end() && it->second == playback_intent_revision_;
}

ProjectState::StartingMark::StartingMark(ProjectState& state, const std::string& uuid,
                                         std::uint64_t intent, bool active)
    : state_{state}, uuid_{uuid} {
    if (!active || uuid_.empty()) return;
    std::lock_guard lock{state_.starting_items_mutex_};
    owned_ = state_.starting_items_.emplace(uuid_, intent).second;
}

ProjectState::StartingMark::~StartingMark() {
    if (!owned_) return;
    std::lock_guard lock{state_.starting_items_mutex_};
    state_.starting_items_.erase(uuid_);
}

bool ProjectState::trigger_item(const std::string& uuid,
                                double fade_in_override_sec,
                                const audio::CueId& exclude_from_ducking,
                                bool consume_armed_override,
                                std::optional<std::uint64_t> expected_stop_revision) {
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    if (expected_stop_revision && *expected_stop_revision != stop_revision()) return false;
    // Pressed again while that cue is still starting: the start under way stands.
    if (item_starting(uuid)) return true;
    ++playback_intent_revision_;
    return trigger_item_impl(lifecycle_lock, uuid, fade_in_override_sec, exclude_from_ducking,
                             consume_armed_override, {});
}

bool ProjectState::trigger_item_impl(std::unique_lock<std::recursive_mutex>& lifecycle_lock,
    const std::string& uuid, double fade_in_override_sec,
    const audio::CueId& exclude_from_ducking, bool consume_armed_override,
    const std::vector<std::uint64_t>& preserved_generations,
    bool already_started, bool buffered) {
    static thread_local unsigned group_dispatch_depth = 0;
    const auto intent = playback_intent_revision_;
    const auto generation = document_generation_;
    const StartingMark starting{*this, uuid, intent, true};
  // Guard the whole body: a malformed item field must never throw uncaught
  // into the network layer. (#5)
  try {
    // Look up the item's type and (for groups) startBehavior + children.
    std::string type;
    std::string start_action;
    std::vector<std::string> child_uuids;
    std::vector<std::pair<std::string, std::string>> selected_leaves;
    std::vector<std::string> group_descendants;
    std::string group_end_action;
    std::string group_end_target;
    std::vector<int> group_end_index;
    json routed_group;
    json default_output_selection;
    std::string default_output;   // the output chosen in Settings, for a group
    {
        std::lock_guard lock{mutex_};
        json* found = nullptr;
        json& doc = document_;
        std::function<void(json&)> walk;
        walk = [&](json& arr) {
            if (found || !arr.is_array()) return;
            for (auto& it : arr) {
                if (found) return;
                if (!it.is_object()) continue;
                if (it.value("uuid", std::string{}) == uuid) { found = &it; return; }
                if (it.value("type", std::string{}) == "group" &&
                    it.contains("children")) walk(it["children"]);
            }
        };
        if (doc.contains("items"))              walk(doc["items"]);
        if (!found && doc.contains("quickPlayItems")) walk(doc["quickPlayItems"]);
        if (!found) return false;

        type = found->value("type", std::string{});
        if (type == "group") {
            if (buffered && !music_opening_cue(found)) return false;
            if (document_.contains("settings") && document_["settings"].is_object()) {
                const auto output = document_["settings"].find("defaultOutputDevice");
                if (output != document_["settings"].end()) {
                    default_output_selection = *output;
                    if (output->is_string()) default_output = output->get<std::string>();
                }
            }
            if (found->contains("startBehavior") &&
                (*found)["startBehavior"].is_object()) {
                start_action = (*found)["startBehavior"]
                                   .value("action", std::string{"play-first"});
            } else {
                start_action = "play-first";
            }
            if (found->contains("children") && (*found)["children"].is_array()) {
                for (auto& c : (*found)["children"]) {
                    if (c.is_object()) {
                        auto u = c.value("uuid", std::string{});
                        if (!u.empty()) child_uuids.push_back(std::move(u));
                    }
                }
            }
            std::function<void(const json&)> collect_descendants = [&](const json& arr) {
                if (!arr.is_array()) return;
                for (const auto& child : arr) {
                    if (!child.is_object()) continue;
                    const auto child_uuid = child.value("uuid", std::string{});
                    if (!child_uuid.empty()) group_descendants.push_back(child_uuid);
                    if (child.value("type", std::string{}) == "group" &&
                        child.contains("children")) collect_descendants(child["children"]);
                }
            };
            std::function<void(const json&)> collect_selected = [&](const json& child) {
                if (!child.is_object()) return;
                const auto child_uuid = child.value("uuid", std::string{});
                if (child.value("type", std::string{}) == "audio") {
                    std::string output;
                    // Empty: the leaf plays through Main (Program's output).
                    if (child.contains("deviceOverride") && child["deviceOverride"].is_string())
                        output = child["deviceOverride"].get<std::string>();
                    if (!child_uuid.empty()) selected_leaves.emplace_back(child_uuid, std::move(output));
                    return;
                }
                if (child.value("type", std::string{}) != "group" ||
                    !child.contains("children") || !child["children"].is_array()) return;
                const auto& children = child["children"];
                std::string nested_action = "play-first";
                if (child.contains("startBehavior") && child["startBehavior"].is_object())
                    nested_action = child["startBehavior"].value("action", std::string{"play-first"});
                if (nested_action == "play-all") {
                    for (const auto& nested : children) collect_selected(nested);
                } else if (!children.empty()) {
                    collect_selected(children.front());
                }
            };
            collect_descendants((*found)["children"]);
            collect_selected(*found);
            routed_group = *found;
            if (found->contains("endBehavior") && (*found)["endBehavior"].is_object()) {
                const auto& end = (*found)["endBehavior"];
                group_end_action = end.value("action", std::string{"nothing"});
                group_end_target = end.value("targetUuid", std::string{});
                if (end.contains("targetIndex") && end["targetIndex"].is_array())
                    for (const auto& value : end["targetIndex"])
                        if (value.is_number_integer()) group_end_index.push_back(value.get<int>());
            }
        }
    }

    if (type == "audio" || type == "card") {
        const bool triggered = play_item_impl(lifecycle_lock, uuid, fade_in_override_sec,
            exclude_from_ducking, -1.0, already_started
                ? ItemPlayPhase::AlreadyStarted : buffered ? ItemPlayPhase::Buffered : ItemPlayPhase::Immediate);
        if (triggered && group_dispatch_depth == 0) cancel_group_runs_for_item(uuid, preserved_generations);
        if (triggered && consume_armed_override) {
            bool armed = false;
            {
                std::lock_guard lock{mutex_};
                armed = next_item_override_ == uuid;
            }
            if (armed) (void)set_next_item_override(""); // Successfully consumed, not auto-arming.
        }
        return triggered;
    }
    if (type == "group") {
        if (child_uuids.empty()) return false;
        const auto current = [&] {
            if (intent != playback_intent_revision_ || generation != document_generation_) return false;
            std::lock_guard lock{mutex_};
            const auto settings = document_.find("settings");
            if ((settings != document_.end() && settings->is_object()
                    ? settings->value("defaultOutputDevice", json{}) : json{}) != default_output_selection)
                return false;
            bool unchanged = false;
            for_each_item(document_, [&](json& item, const std::string&) {
                if (item.value("uuid", std::string{}) == uuid) unchanged = item == routed_group;
            });
            return unchanged;
        };
        bool main_ready = false;
        for (const auto& [leaf, output] : selected_leaves) {
            if (buffered) {
                if (!play_item_impl(lifecycle_lock, leaf, fade_in_override_sec, exclude_from_ducking, -1.0, ItemPlayPhase::PrepareBuffered))
                    return false;
                continue;
            }
            if (!play_item_impl(lifecycle_lock, leaf, fade_in_override_sec, exclude_from_ducking, -1.0, ItemPlayPhase::Validate)) return false;
            if (!output.empty()) {
                const auto mixer = ensure_device_routing(output, &lifecycle_lock);
                if (intent != playback_intent_revision_ || generation != document_generation_) return false;
                if (mixer.empty()) return reject_output_selection(output, leaf);
            } else if (!main_ready) {
                const auto mixer = ensure_program_main(lifecycle_lock, current);
                if (!current()) return false;
                if (mixer.empty())
                    return reject_output_selection(default_output.empty() ? std::string{"System Default"} : default_output, leaf);
                main_ready = true;
            }
            const auto id = item_to_cue_id(leaf);
            const auto cue = id ? engine_.find_cue(*id) : nullptr;
            if (!cue) return false;
            if (cue->stats().transport == audio::TransportState::Stopped &&
                !cue->prepared_start_ready(cue->playback_revision()) &&
                !play_item_impl(lifecycle_lock, leaf, fade_in_override_sec, exclude_from_ducking, -1.0, ItemPlayPhase::Prepare))
                return false;
        }
        if (!current()) return false;
        if (group_dispatch_depth == 0) cancel_group_runs_for_item(uuid, preserved_generations);
        struct GroupDispatchGuard {
            unsigned& depth;
            explicit GroupDispatchGuard(unsigned& value) : depth(value) { ++depth; }
            ~GroupDispatchGuard() { --depth; }
        } dispatch_guard{group_dispatch_depth};
        bool triggered = false;
        if (start_action == "play-all") {
            for (const auto& child_uuid : child_uuids) {
                if (intent != playback_intent_revision_ || generation != document_generation_) return false;
                if (trigger_item_impl(lifecycle_lock, child_uuid, fade_in_override_sec,
                                 exclude_from_ducking, false, {}, false, buffered)) triggered = true;
            }
        } else {
            triggered = trigger_item_impl(lifecycle_lock, child_uuids.front(), fade_in_override_sec,
                                     exclude_from_ducking, false, {}, false, buffered);
        }
        if (intent != playback_intent_revision_ || generation != document_generation_) return false;
        if (triggered) {
            if (group_end_action == "next") {
                const auto backup = music_backup_for(uuid);
                if (!backup.empty()) {
                    const auto next = resolve_advance_target(uuid, /*manual_override_only=*/true);
                    prepare_music_target(next);
                    if (backup != next) prepare_music_target(backup);
                }
            }
            std::lock_guard lock{sequencer_mutex_};
            group_runs_.erase(
                std::remove_if(group_runs_.begin(), group_runs_.end(),
                    [&](const GroupRun& run) { return run.group_uuid == uuid; }),
                group_runs_.end());
            group_runs_.push_back(GroupRun{
                uuid, std::move(group_descendants), group_end_action,
                group_end_target, std::move(group_end_index), ++next_group_generation_});
        }

        // A group-level Up Next choice is spent only after at least one child
        bool armed_here = false;
        {
            std::lock_guard lock{mutex_};
            armed_here = detail::should_consume_group_override(
                next_item_override_, uuid, triggered);
        }
        if (armed_here && consume_armed_override)
            (void)set_next_item_override(""); // Successfully consumed, not auto-arming.
        return triggered;
    }
    return false;
  } catch (const std::exception& e) {
    Logger::error("ProjectState::trigger_item('{}') failed: {}", uuid, e.what());
    return false;
  }
}

// ---------------------------------------------------------------------------
// Per-device routing — each cue with a `deviceOverride` is wired through a
// dedicated mixer + pair of master channels into that specific output
// device. Items without an override fall through to the engine's default
// Main mixer (master channels 0/1, default device).
// ---------------------------------------------------------------------------
void ProjectState::release_device_routings() {
    std::lock_guard routing_lock{device_routing_mutex_};
    ++device_routing_generation_;
    std::vector<DeviceRouting> stale;
    {
        std::lock_guard lock{mutex_};
        stale.reserve(device_routings_.size());
        for (const auto& [_, routing] : device_routings_)
            stale.push_back(routing);
        device_routings_.clear();
        next_override_master_ = 2;
    }
    for (const auto& routing : stale) {
        engine_.remove_mixer_channel(routing.mixer);
        engine_.clear_master_assignment(routing.master_l);
        engine_.clear_master_assignment(routing.master_r);
        engine_.close_device(routing.device);
    }
}

audio::MixerChannelId
ProjectState::ensure_device_routing(const std::string& device_name,
                                    std::unique_lock<std::recursive_mutex>* lifecycle_lock) {
    auto devices = engine_.enumerate_devices();
    auto selected = detail::resolve_output_device(device_name, devices);
    if (!selected && lifecycle_lock) {
        // Not in the background-refreshed list: perhaps plugged in a moment
        // ago. One fresh look, with the playback lock released.
        lifecycle_lock->unlock();
        devices = engine_.enumerate_devices_fresh(kFreshDeviceLook);
        lifecycle_lock->lock();
        selected = detail::resolve_output_device(device_name, devices);
    }
    if (!selected) {
        if (lifecycle_lock)
            Logger::warn("Output '{}' is unavailable or ambiguous; reselect an output device", device_name);
        return {};
    }
    return ensure_device_routing_impl(selected->display_name, selected->display_name,
        detail::reusable_open_output(*selected), lifecycle_lock);
}

bool ProjectState::reject_output_selection(const std::string& selection,
                                           const std::string& item_uuid) {
    const std::string message = "Output device '" + selection +
        "' is unavailable or ambiguous. Reselect an output device.";
    Logger::warn("{}", message);
    std::function<void(const json&)> cb;
    { std::lock_guard lock{mutex_}; cb = ui_state_broadcaster_; }
    if (cb) cb(json{{"type", "playback_error"}, {"code", "output_device_unavailable"},
                    {"message", message}, {"item_uuid", item_uuid}, {"device", selection}});
    return false;
}

std::string ProjectState::program_output_selection() const {
    std::lock_guard lock{mutex_};
    const auto settings = document_.find("settings");
    if (settings == document_.end() || !settings->is_object()) return {};
    const auto output = settings->find("defaultOutputDevice");
    return output != settings->end() && output->is_string() ? output->get<std::string>() : std::string{};
}

audio::DeviceId ProjectState::open_program_output(const std::string& selection) {
    if (selection.empty()) return engine_.open_default_device();
    auto devices = engine_.enumerate_devices();
    auto selected = detail::resolve_output_device(selection, devices);
    if (!selected) {
        // Perhaps plugged in a moment ago (called with the playback lock released).
        devices = engine_.enumerate_devices_fresh(kFreshDeviceLook);
        selected = detail::resolve_output_device(selection, devices);
    }
    if (!selected) {
        Logger::warn("Output '{}' is unavailable or ambiguous; reselect an output device", selection);
        return {};
    }
    const auto opened = detail::reusable_open_output(*selected);
    const auto device = engine_.open_device_by_name(opened ? opened->value : selected->display_name, 2);
    // An open device that closed in the meantime must not resolve to another.
    if (opened && !device.empty() && device != *opened) {
        engine_.close_device(device);
        return {};
    }
    return device;
}

audio::MixerChannelId ProjectState::bind_program_main(
    const audio::DeviceId& device, const std::string& selection, bool route_unassigned) {
    const auto binding = engine_.retarget_main_output(device);
    if (!binding.bound) {
        if (!device.empty()) engine_.close_device(device);
        return {};
    }
    // Main keeps the reference it was just given; the one it held goes.
    if (!binding.previous.empty()) engine_.close_device(binding.previous);
    {
        std::lock_guard lock{mutex_};
        main_follows_ = selection;
    }
    if (binding.previous != device)
        Logger::info("Program output: Main now plays through '{}'", selection.empty() ? "System Default" : selection);
    return engine_.ensure_main_output([] { return audio::DeviceId{}; }, route_unassigned);
}

audio::MixerChannelId ProjectState::program_main_if_ready() {
    const auto selection = program_output_selection();
    {
        std::lock_guard lock{mutex_};
        if (main_follows_ != selection) return {};
    }
    return engine_.ensure_main_output([] { return audio::DeviceId{}; });
}

audio::MixerChannelId ProjectState::ensure_program_main(
    std::unique_lock<std::recursive_mutex>& lifecycle_lock, const std::function<bool()>& current,
    bool route_unassigned) {
    const auto selection = program_output_selection();
    bool following = false;
    {
        std::lock_guard lock{mutex_};
        following = main_follows_ == selection;
    }
    if (following && !engine_.main_output_device().empty())
        return engine_.ensure_main_output([] { return audio::DeviceId{}; }, route_unassigned);
    // Open what Program should play through, then hand it to Main.
    lifecycle_lock.unlock();
    audio::DeviceId device;
    try {
        device = open_program_output(selection);
    } catch (...) {
        lifecycle_lock.lock();
        throw;
    }
    lifecycle_lock.lock();
    if (!current() || program_output_selection() != selection) {
        if (!device.empty()) engine_.close_device(device);
        return {};
    }
    if (device.empty()) return {};
    return bind_program_main(device, selection, route_unassigned);
}

audio::DeviceId ProjectState::open_output_for_edit(
    const std::string& name, std::unique_lock<std::recursive_mutex>& lifecycle_lock,
    std::unique_lock<std::recursive_mutex>* project_lock, const std::function<bool()>& current,
    std::unique_lock<std::mutex>* preparation_lock) {
    lifecycle_lock.unlock();
    if (preparation_lock) preparation_lock->unlock();
    if (project_lock) project_lock->unlock();
    const auto device = engine_.open_device_by_name(name, 2);
    // Restore project, preparation and playback ownership in their normal order.
    if (project_lock) project_lock->lock();
    if (preparation_lock) preparation_lock->lock();
    lifecycle_lock.lock();
    if (current()) return device;
    if (!device.empty()) engine_.close_device(device);
    return {};
}

audio::MixerChannelId ProjectState::ensure_device_routing_impl(
    const std::string& routing_key,
    const std::string& device_name,
    std::optional<audio::DeviceId> required_open_device,
    std::unique_lock<std::recursive_mutex>* lifecycle_lock,
    const std::function<audio::DeviceId()>& open) {
    std::unique_lock routing_lock{device_routing_mutex_};
    if (routing_key.empty() || device_name.empty()) return {};
    {
        std::lock_guard lock{mutex_};
        if (required_open_device) {
            for (const auto& [_, routing] : device_routings_) {
                if (routing.device.value == required_open_device->value) {
                    return routing.mixer;
                }
            }
        }
    }
    if (!lifecycle_lock && !open) return {};

    // Device-name matching is intentionally delegated to the engine only
    // after callers that require exact matching have resolved a catalog entry.
    const auto routing_generation = device_routing_generation_;
    const auto playback_intent = lifecycle_lock ? playback_intent_revision_ : 0;
    const auto document_generation = lifecycle_lock ? document_generation_ : 0;
    routing_lock.unlock();
    if (lifecycle_lock) lifecycle_lock->unlock();
    audio::DeviceId dev;
    try {
        dev = open ? open() : engine_.open_device_by_name(
            required_open_device ? required_open_device->value : device_name, 2);
    } catch (...) {
        if (lifecycle_lock) lifecycle_lock->lock();
        throw;
    }
    if (lifecycle_lock) lifecycle_lock->lock();
    routing_lock.lock();
    if (routing_generation != device_routing_generation_ ||
        (lifecycle_lock && (playback_intent != playback_intent_revision_ ||
                            document_generation != document_generation_))) {
        if (!dev.empty()) engine_.close_device(dev);
        return {};
    }
    if (dev.empty()) {
        Logger::warn("ensure_device_routing: could not open '{}'", device_name);
        return {};
    }
    if (required_open_device && dev.value != required_open_device->value) {
        engine_.close_device(dev);
        Logger::warn("ensure_device_routing: '{}' did not resolve to required id '{}'",
                     device_name, required_open_device->value);
        return {};
    }

    // Re-use an existing strip for the same native device even when one caller
    // selected it by stable catalog name and another by its ephemeral open id.
    audio::MixerChannelId existing_mixer;
    {
        std::lock_guard lock{mutex_};
        for (const auto& [_, routing] : device_routings_) {
            if (routing.device.value == dev.value) {
                existing_mixer = routing.mixer;
                break;
            }
        }
    }
    if (!existing_mixer.empty()) {
        engine_.close_device(dev);  // release the reference just acquired
        return existing_mixer;
    }

    audio::MasterChannelIndex master_l{};
    audio::MasterChannelIndex master_r{};
    bool masters_available = false;
    {
        std::lock_guard lock{mutex_};
        // Bound-check master allocation. Each distinct device override consumes
        // a pair of master channels growing upward from next_override_master_,
        // while the top two channels of the bus are reserved for preview.
        const audio::MasterChannelIndex bus_width = engine_.config().master_channels;
        const audio::MasterChannelIndex reserved_base =
            (bus_width >= 2) ? static_cast<audio::MasterChannelIndex>(bus_width - 2) : 0;
        masters_available = next_override_master_ + 1 < reserved_base;
        if (masters_available) {
            master_l = next_override_master_;
            master_r = next_override_master_ + 1;
            next_override_master_ += 2;
        } else {
            Logger::error(
                "ensure_device_routing: out of master channels for '{}' "
                "(next={}, reserved_base={}, bus_width={}); requested output rejected",
                device_name, next_override_master_, reserved_base, bus_width);
        }
    }
    if (!masters_available) {
        engine_.close_device(dev);
        return {};
    }

    const auto mixer = engine_.create_mixer_channel("Output: " + device_name);
    engine_.assign_master_to_device(master_l, dev, 0);
    engine_.assign_master_to_device(master_r, dev, 1);
    engine_.route_mixer_to_master(mixer, master_l, 0.0f, 0);
    engine_.route_mixer_to_master(mixer, master_r, 0.0f, 1);

    std::optional<DeviceRouting> replaced;
    {
        std::lock_guard lock{mutex_};
        if (const auto old = device_routings_.find(routing_key); old != device_routings_.end())
            replaced = old->second;
        device_routings_[routing_key] = DeviceRouting{dev, mixer, master_l, master_r};
    }
    if (replaced) {
        engine_.remove_mixer_channel(replaced->mixer);
        engine_.clear_master_assignment(replaced->master_l);
        engine_.clear_master_assignment(replaced->master_r);
        engine_.close_device(replaced->device);
    }
    Logger::info("ensure_device_routing: '{}' → mixer '{}' (masters {}/{})",
                 device_name, mixer.value, master_l, master_r);
    return mixer;
}
void ProjectState::route_cue_to_mixer(const audio::CueId& cue,
                                      const audio::MixerChannelId& mixer, bool keep_ltc) {
    auto pi = engine_.find_cue(cue);
    if (!pi) return;
    // The LTC synthetic channel is always the LAST source channel — it must
    // never feed the audible mixer (it gets its own device routing from
    // apply_ltc_device_routing()). Only the real audio channels route here.
    const auto audio_count = pi->file_channel_count();

    // Drop prior Program routes for this cue — including the engine's
    // auto-created "Main" mixer, which ProjectState does NOT track by id. The
    // previous implementation only unrouted from mixers we knew about (mixers_
    // + device_routings_), so a cue pinned to a specific output device stayed
    // routed to Main → the platform-default device as well and played out of
    // both. Settings changes keep the independent LTC feed connected.
    engine_.unroute_item_from_all_mixers(cue, keep_ltc && pi->ltc_enabled()
        ? std::optional{static_cast<audio::ChannelIndex>(audio_count)} : std::nullopt);

    for (audio::ChannelIndex c = 0; c < audio_count; ++c) {
        const auto gains = pi->stereo_mix_gains(c);
        if (gains[0] > 0.0f && gains[0] == gains[1]) {
            engine_.route_item_source_to_mixer(cue, c, mixer,
                20.0f * std::log10(gains[0]), audio::kAllMixerLanes);
        } else {
            for (audio::ChannelIndex lane = 0; lane < audio::kMixerLanes; ++lane)
                if (gains[lane] > 0.0f)
                    engine_.route_item_source_to_mixer(cue, c, mixer,
                        20.0f * std::log10(gains[lane]), lane);
        }
    }
}

// ---------------------------------------------------------------------------
// Preview routing — independent playback of a cue through the configured
// preview device, used for DJ-style pre-listening. The infrastructure
// (device + mixer + master assignments) is set up lazily on first preview
// and reused for subsequent ones.
// ---------------------------------------------------------------------------
namespace {
// Master channels reserved for preview output. Picked from the tail of the
// 32-channel master bus so they don't collide with project routing.
constexpr audio::MasterChannelIndex kPreviewMasterL = 30;
constexpr audio::MasterChannelIndex kPreviewMasterR = 31;
}  // namespace

bool ProjectState::start_preview(const std::string& item_uuid, json* result) {
    if (item_uuid.empty()) return false;
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    const auto intent = ++preview_intent_revision_;
    const auto generation = document_generation_;

    // 1. Snapshot the source reference before probing storage.
    detail::MediaPaths paths;
    double in_point = 0.0;
    double out_point = 0.0;
    bool loop = false;
    std::string preview_device_name;
    json item_snapshot;
    json preview_setting;
    {
        std::lock_guard lock{mutex_};
        // path
        for_each_item(document_,
            [&](json& it, const std::string&) {
                if (it.value("uuid", std::string{}) != item_uuid) return;
                item_snapshot = it;
                paths = media_paths(it, document_.value("folderPath", std::string{}));
                in_point = it.value("inPoint", 0.0);
                out_point = it.value("outPoint", 0.0);
                loop = it.contains("endBehavior") && it["endBehavior"].is_object()
                    && it["endBehavior"].value("action", std::string{}) == "loop";
            });
        // Persist the catalog name; legacy projects can carry a current open id.
        if (document_.contains("settings") && document_["settings"].is_object()) {
            const auto& s = document_["settings"];
            preview_setting = s.value("previewDevice", json{});
            if (s.contains("previewDevice") && s["previewDevice"].is_string()) {
                preview_device_name = s["previewDevice"].get<std::string>();
            }
        }
    }
    const auto current = [&] {
        if (intent != preview_intent_revision_ || generation != document_generation_) return false;
        std::lock_guard lock{mutex_};
        bool unchanged = false;
        for_each_item(document_, [&](json& item, const std::string&) {
            if (item.value("uuid", std::string{}) == item_uuid)
                unchanged = item == item_snapshot && paths == media_paths(item, document_.value("folderPath", std::string{}));
        });
        const auto settings = document_.find("settings");
        const json selected = settings != document_.end() && settings->is_object()
            ? settings->value("previewDevice", json{}) : json{};
        return unchanged && selected == preview_setting;
    };
    lifecycle_lock.unlock();
    const auto file_path = resolve_media_path(paths);
    if (file_path.empty()) {
        Logger::warn("preview: item '{}' has no resolvable file path", item_uuid);
        return false;
    }
    std::unique_lock preparation_lock{preview_preparation_mutex_};
    lifecycle_lock.lock();
    if (!current()) return false;
    lifecycle_lock.unlock();
    const auto devices = engine_.enumerate_devices();
    const auto selected = detail::resolve_output_device(preview_device_name, devices);
    if (!selected) return reject_output_selection(preview_device_name, item_uuid);
    const auto required_open_device = detail::reusable_open_output(*selected);
    preview_device_name = selected->display_name;

    // 2. Tear down any in-flight preview cleanly. Keep the mixer + device
    // open if we have them — they're reused below.
    {
        audio::CueId prev_cue;
        {
            std::lock_guard lock{mutex_};
            prev_cue = preview_cue_;
            preview_cue_ = audio::CueId{};
            preview_item_uuid_.clear();
            ++preview_state_revision_;
        }
        if (!prev_cue.empty()) {
            engine_.stop(prev_cue);
            engine_.unload_cue(prev_cue);
        }
    }

    // 3. Ensure preview infrastructure (device open + mixer + master wiring).
    audio::MixerChannelId preview_mixer;
    {
        // If the user changed the preview device since our last setup,
        // close the old one and start fresh.
        std::string current_name;
        audio::DeviceId current_device;
        audio::MixerChannelId current_mixer;
        {
            std::lock_guard lock{mutex_};
            current_name   = preview_device_name_;
            current_device = preview_device_;
            current_mixer  = preview_mixer_;
        }

        if (preview_device_name.empty()) {
            Logger::warn("preview: no preview device configured in settings");
            return false;
        }

        if ((required_open_device ? current_device != *required_open_device
                                  : current_name != preview_device_name) &&
            !current_device.empty()) {
            // Close old preview device + mixer.
            engine_.close_device(current_device);
            if (!current_mixer.empty()) engine_.remove_mixer_channel(current_mixer);
            std::lock_guard lock{mutex_};
            preview_device_ = audio::DeviceId{};
            preview_mixer_  = audio::MixerChannelId{};
            preview_device_name_.clear();
            current_device = {};
            current_mixer = {};
        }

        if (current_device.empty()) {
            // Open the device, create a dedicated "Preview" mixer, wire it.
            const auto dev = engine_.open_device_by_name(
                required_open_device ? required_open_device->value : preview_device_name, 2);
            if (dev.empty() || (required_open_device && dev != *required_open_device)) {
                if (!dev.empty()) engine_.close_device(dev);
                return reject_output_selection(preview_device_name, item_uuid);
            }
            const auto mixer = engine_.create_mixer_channel("Preview");
            engine_.assign_master_to_device(kPreviewMasterL, dev, 0);
            engine_.assign_master_to_device(kPreviewMasterR, dev, 1);
            engine_.route_mixer_to_master(mixer, kPreviewMasterL, 0.0f, 0);
            engine_.route_mixer_to_master(mixer, kPreviewMasterR, 0.0f, 1);
            {
                std::lock_guard lock{mutex_};
                preview_device_      = dev;
                preview_mixer_       = mixer;
                preview_device_name_ = preview_device_name;
                preview_mixer = mixer;
            }
        } else {
            preview_mixer = current_mixer;
            std::lock_guard lock{mutex_};
            preview_device_name_ = preview_device_name;
        }
    }

    // 4. Load the file as a fresh engine cue, route it to the preview mixer
    // ONLY (no auto-routing to Main). prime + play.
    const auto cue_id = engine_.load_cue_no_route(file_path);
    if (cue_id.empty()) return false;

    auto pi = engine_.find_cue(cue_id);
    bool primed = false;
    if (pi) {
        route_cue_to_mixer(cue_id, preview_mixer);
        pi->set_out_point_seconds(out_point > in_point ? out_point : 0.0);
        pi->set_loop(loop, in_point);
        primed = pi->prime(2.0, in_point);
    }
    lifecycle_lock.lock();
    if (!primed || !current() || engine_.find_cue(cue_id) != pi) {
        lifecycle_lock.unlock();
        engine_.unload_cue(cue_id);
        return false;
    }
    {
        std::lock_guard lock{mutex_};
        pi->set_group_gain_linear(group_gain_locked(item_uuid));
        preview_cue_       = cue_id;
        preview_item_uuid_ = item_uuid;
        ++preview_state_revision_;
    }
    engine_.play(cue_id);
    if (result) *result = preview_state();
    Logger::info("preview: started for item '{}' on '{}'", item_uuid, preview_device_name);
    return true;
}

// ---------------------------------------------------------------------------
// Card music — a song played through the normal outputs, outside the cue system
// ---------------------------------------------------------------------------
void ProjectState::reap_card_music() {
    std::vector<audio::CueId> done;
    {
        std::lock_guard lock{mutex_};
        auto& retired = card_music_retired_;
        for (auto it = retired.begin(); it != retired.end();) {
            const auto cue = engine_.find_cue(*it);
            if (!cue || cue->stats().transport == audio::TransportState::Stopped) { done.push_back(*it); it = retired.erase(it); }
            else ++it;
        }
    }
    for (const auto& id : done) engine_.unload_cue(id);
}

namespace {
double card_music_linear(double volume_db) {
    if (!std::isfinite(volume_db)) volume_db = 0.0;
    // Same range as an audio cue's Volume, so the playlist row reads alike.
    volume_db = std::clamp(volume_db, -60.0, 12.0);
    return volume_db <= -60.0 ? 0.0 : std::pow(10.0, volume_db / 20.0);
}
}

bool ProjectState::set_card_music_volume(double volume_db, const std::string& owner_uuid) {
    const auto linear = card_music_linear(volume_db);
    audio::CueId id; std::string item;
    double group = 1.0;
    {
        std::lock_guard lock{mutex_};
        // A level for another card's music leaves the playing music alone.
        if (!owner_uuid.empty() && owner_uuid != card_music_owner_uuid_) return false;
        card_music_volume_linear_ = linear;
        id = card_music_cue_; item = card_music_item_uuid_;
        if (!item.empty()) group = group_gain_locked(item);
    }
    const auto cue = id.empty() ? nullptr : engine_.find_cue(id);
    if (!cue) return false;
    cue->set_group_gain_linear(group * linear);
    return true;
}

bool ProjectState::start_card_music(const std::string& item_uuid, const std::string& owner_uuid, std::string* error, double volume_db) {
    const auto fail = [&](std::string message) { if (error) *error = std::move(message); return false; };
    reap_card_music();
    json item;
    detail::MediaPaths paths;
    std::string device_override;
    {
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](json& it, const std::string&) {
            if (it.value("uuid", std::string{}) == item_uuid && it.value("type", std::string{}) == "audio") item = it;
        });
        if (item.empty()) return fail("song not found in this show");
        paths = media_paths(item, document_.value("folderPath", std::string{}));
        if (item.contains("deviceOverride") && item["deviceOverride"].is_string()) device_override = item["deviceOverride"].get<std::string>();
    }
    const auto file = resolve_media_path(paths);
    if (file.empty()) return fail("song file not found");
    const auto cue_id = engine_.load_cue_no_route(file);
    if (cue_id.empty()) return fail("song could not be decoded");
    const auto cue = engine_.find_cue(cue_id);
    const double in_point = item.value("inPoint", 0.0);
    if (!cue) { engine_.unload_cue(cue_id); return fail("song could not be decoded"); }
    apply_audio_item_levels(item, cue);
    cue->set_out_point_seconds(item.value("outPoint", 0.0) > in_point ? item.value("outPoint", 0.0) : 0.0);
    cue->set_loop(false, in_point);
    if (!cue->prime(2.0, in_point)) { engine_.unload_cue(cue_id); return fail("song could not be read"); }
    // Same output as the playlist song: its own output, else Main.
    audio::MixerChannelId mixer;
    {
        std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
        mixer = device_override.empty() ? ensure_program_main(lifecycle_lock, [] { return true; })
                                        : ensure_device_routing(device_override, &lifecycle_lock);
    }
    if (mixer.empty()) { engine_.unload_cue(cue_id); return fail("output could not be opened"); }
    route_cue_to_mixer(cue_id, mixer);
    audio::CueId previous;
    {
        std::lock_guard lock{mutex_};
        card_music_volume_linear_ = card_music_linear(volume_db);
        cue->set_group_gain_linear(group_gain_locked(item_uuid) * card_music_volume_linear_);
        previous = card_music_cue_;
        card_music_cue_ = cue_id;
        card_music_item_uuid_ = item_uuid;
        card_music_owner_uuid_ = owner_uuid;
        if (!previous.empty()) card_music_retired_.push_back(previous);
    }
    if (!previous.empty()) engine_.stop(previous);
    engine_.play(cue_id);
    Logger::playback("CARD MUSIC: '{}' for card '{}'", item.value("displayName", item_uuid), owner_uuid);
    return true;
}

void ProjectState::stop_card_music(bool fade) {
    audio::CueId cue;
    {
        std::lock_guard lock{mutex_};
        cue = card_music_cue_;
        card_music_cue_ = audio::CueId{};
        card_music_item_uuid_.clear();
        card_music_owner_uuid_.clear();
        if (!cue.empty() && fade) card_music_retired_.push_back(cue);
    }
    if (cue.empty()) return;
    engine_.stop(cue);
    if (!fade) engine_.unload_cue(cue);
}

bool ProjectState::pause_card_music(bool paused) {
    const auto cue = engine_.find_cue([&] { std::lock_guard lock{mutex_}; return card_music_cue_; }());
    if (!cue) return false;
    if (paused) cue->pause(); else cue->resume();
    return true;
}

bool ProjectState::seek_card_music(double seconds) {
    const auto cue = engine_.find_cue([&] { std::lock_guard lock{mutex_}; return card_music_cue_; }());
    if (!cue || !std::isfinite(seconds) || seconds < 0.0) return false;
    cue->seek_seconds(seconds);
    return true;
}

json ProjectState::card_music_state() {
    reap_card_music();
    audio::CueId id; std::string item, owner;
    {
        std::lock_guard lock{mutex_};
        id = card_music_cue_; item = card_music_item_uuid_; owner = card_music_owner_uuid_;
    }
    const auto cue = id.empty() ? nullptr : engine_.find_cue(id);
    if (!cue) return json{{"active", false}};
    const auto stats = cue->stats();
    const bool ended = cue->take_natural_end();
    const char* transport = ended ? "ended"
        : stats.transport == audio::TransportState::Stopped ? "stopped"
        : stats.transport == audio::TransportState::Paused ? "paused" : "playing";
    return json{{"active", true}, {"itemUuid", item}, {"ownerUuid", owner}, {"transport", transport}, {"playheadSec", stats.playhead_seconds}};
}

bool ProjectState::stop_preview(json* result) {
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    ++preview_intent_revision_;
    audio::CueId cue;
    {
        std::lock_guard lock{mutex_};
        cue = preview_cue_;
        preview_cue_ = audio::CueId{};
        preview_item_uuid_.clear();
        ++preview_state_revision_;
    }
    if (result) *result = preview_state();
    if (cue.empty()) return false;
    lifecycle_lock.unlock();
    engine_.stop(cue);
    engine_.unload_cue(cue);
    Logger::info("preview: stopped");
    return true;
}

json ProjectState::preview_state() const {
    std::lock_guard lock{mutex_};
    return json{{"active", !preview_item_uuid_.empty()}, {"itemUuid", preview_item_uuid_},
        {"cueId", preview_cue_.value}, {"revision", preview_state_revision_},
        {"project_session_id", project_session_id_}};
}

std::string ProjectState::current_preview_item_uuid() const {
    std::lock_guard lock{mutex_};
    return preview_item_uuid_;
}

audio::CueId ProjectState::current_preview_cue_id() const {
    std::lock_guard lock{mutex_};
    return preview_cue_;
}

// ---------------------------------------------------------------------------
// QuickPlay slot bindings
// ---------------------------------------------------------------------------
bool ProjectState::set_quick_play_slot(int slot, const std::string& item_uuid) {
    if (slot < 0 || slot >= 64) return false;
    std::lock_guard lock{mutex_};
    if (!document_.contains("quickPlaySlots") || !document_["quickPlaySlots"].is_array()) {
        document_["quickPlaySlots"] = json::array();
    }
    auto& arr = document_["quickPlaySlots"];
    // Remove any existing binding for this slot.
    arr.erase(std::remove_if(arr.begin(), arr.end(),
                             [&](const json& c){
                                 return c.value("slot", -1) == slot;
                             }),
              arr.end());
    arr.push_back(json{
        {"slot",     slot},
        {"itemUuid", item_uuid},
        {"index",    json::array({-1, slot})},
    });
    return true;
}

bool ProjectState::clear_quick_play_slot(int slot) {
    std::lock_guard lock{mutex_};
    if (!document_.contains("quickPlaySlots") || !document_["quickPlaySlots"].is_array()) {
        return false;
    }
    auto& arr = document_["quickPlaySlots"];
    const auto before = arr.size();
    arr.erase(std::remove_if(arr.begin(), arr.end(),
                             [&](const json& c){
                                 return c.value("slot", -1) == slot;
                             }),
              arr.end());
    return arr.size() != before;
}

// ---------------------------------------------------------------------------
// Theme + settings patches
// ---------------------------------------------------------------------------
bool ProjectState::patch_theme(const json& patch) {
    if (!patch.is_object()) return false;
    std::lock_guard lock{mutex_};
    if (!document_.contains("theme") || !document_["theme"].is_object()) {
        document_["theme"] = json::object();
    }
    for (auto& [k, v] : patch.items()) document_["theme"][k] = v;
    return true;
}

std::optional<json> ProjectState::replace_picture(
    const std::string& destination, const json& before, const json& after) {
    const auto picture = [](const json& value) {
        return value.is_object() && value.size() == 2 && value.contains("card") &&
            value.contains("image") && value["image"].is_string();
    };
    // The old value may be invalid: operators must still be able to replace it.
    if (!picture(before) || !picture(after) || !(after["card"].is_null() || after["card"].is_object()))
        throw std::invalid_argument("a picture needs a card object or null and an image path");
    if (!after["card"].is_null() && !after["image"].get_ref<const std::string&>().empty())
        throw std::invalid_argument("a picture cannot select both a card and an image");
    const bool playlist = destination == "playlist";
    const bool group = destination.compare(0, 6, "group:") == 0 && destination.size() > 6;
    const bool cue = destination.compare(0, 4, "cue:") == 0 && destination.size() > 4;
    if (!playlist && !group && !cue) throw std::invalid_argument("unknown picture destination");

    // The session/operation lock held by the caller fences show changes and
    // other REST edits. Compare and replace under the document lock too, without
    // calling update_item (which refreshes audio follows and live properties).
    std::lock_guard lock{mutex_};
    json* source = nullptr;
    const std::string uuid = playlist ? std::string{} : destination.substr(group ? 6 : 4);
    if (playlist) {
        const auto settings = document_.find("settings");
        if (settings != document_.end() && settings->is_object()) source = &*settings;
    } else {
        for_each_item(document_, [&](json& item, const std::string&) {
            if (!source && item.value("uuid", std::string{}) == uuid &&
                item.value("type", std::string{}) == (group ? "group" : "audio")) source = &item;
        });
        if (!source) return std::nullopt;
    }
    const char* card_key = playlist ? "videoStandbyCard" : "card";
    const char* image_key = playlist ? "videoStandbyImage" : "imagePath";
    json current{{"card", nullptr}, {"image", ""}};
    if (source) {
        current["card"] = source->value(card_key, json(nullptr));
        const auto image = source->find(image_key);
        if (image != source->end() && image->is_string()) current["image"] = *image;
    }
    if (current != before) return std::nullopt;
    if (!source) {
        document_["settings"] = json::object();
        source = &document_["settings"];
    }
    json patch{{card_key, after["card"]}, {image_key, after["image"]}};
    // Preserve the legacy empty standby-image representation.
    if (playlist && after["image"].get_ref<const std::string&>().empty()) patch[image_key] = nullptr;
    for (const auto& [key, value] : patch.items()) (*source)[key] = value;
    if (playlist) return json{{"op", "settings_patched"}, {"settings", patch}};
    return json{{"op", "item_updated"}, {"uuid", uuid}, {"patch", patch}};
}

bool ProjectState::patch_settings(
    const json& patch_in, std::unique_lock<std::recursive_mutex>* project_lock) {
    if (!patch_in.is_object()) return false;
    std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
    json patch = patch_in;
    if (auto ceiling = patch.find("limiterCeilingDb");
        ceiling != patch.end() && !ceiling->is_null()) {
        if (!ceiling->is_number()) return false;
        const double db = ceiling->get<double>();
        if (!std::isfinite(db) || db < -60.0 || db > 0.0) return false;
    }
    if (auto count = patch.find("quickPlaySlotCount");
        count != patch.end() && !count->is_null()) {
        if (!count->is_number_integer()) return false;
        const auto slots = count->get<std::int64_t>();
        if (slots < 1 || slots > 64) return false;
    }
    // The client sends every setting on any change (Auto-save, a standby
    // picture). An output that stays as chosen must not reopen or move Main.
    if (auto output = patch.find("defaultOutputDevice");
        output != patch.end() && (output->is_null() || output->is_string())) {
        const auto requested = output->is_string() ? output->get<std::string>() : std::string{};
        if (requested == program_output_selection()) patch.erase(output);
    }
    // Nor may an unchanged preview or LTC output: applying it again cancels
    // playing cues' prepared follows, stops a preview and moves LTC mid-cue,
    // and one that is unplugged right now would refuse every other setting.
    for (const char* key : {"previewDevice", "ltcDevice"}) {
        const auto selection = patch.find(key);
        if (selection == patch.end() || !(selection->is_null() || selection->is_string())) continue;
        const auto requested = selection->is_string() ? selection->get<std::string>() : std::string{};
        std::string saved;
        {
            std::lock_guard lock{mutex_};
            const auto settings = document_.find("settings");
            if (settings != document_.end() && settings->is_object()) {
                const auto value = settings->find(key);
                if (value != settings->end() && value->is_string()) saved = value->get<std::string>();
            }
        }
        if (requested == saved) patch.erase(selection);
    }
    const auto edit = ++settings_intent_revision_;
    const auto generation = document_generation_;
    const auto stopped = stop_revision();
    const auto session = project_session_id();
    const auto current = [&] {
        return edit == settings_intent_revision_ && generation == document_generation_ &&
            stopped == stop_revision() && session == project_session_id();
    };
    audio::MixerChannelId ltc_mixer;
    // Program plays through Main: open the chosen output (or, cleared, the
    // system default) before committing, and hand it to Main afterwards.
    audio::DeviceId program_device;
    struct ReleaseUnused {
        audio::AudioEngine& engine;
        audio::DeviceId& device;
        ~ReleaseUnused() { if (!device.empty()) engine.close_device(device); }
    } release_unused{engine_, program_device};
    for (const char* key : {"defaultOutputDevice", "previewDevice", "ltcDevice"}) {
        const bool program = std::string_view{key} == "defaultOutputDevice";
        const auto selection = patch.find(key);
        if (selection == patch.end()) continue;
        if (!selection->is_null() && !selection->is_string()) return false;
        const auto requested = selection->is_string() ? selection->get<std::string>() : std::string{};
        if (requested.empty()) {
            if (!program) continue;
            program_device = open_output_for_edit("", lifecycle_lock, project_lock, current);
            if (!current()) return false;
            if (program_device.empty()) return reject_output_selection("System Default");
            continue;
        }
        const auto devices = engine_.enumerate_devices();
        const auto selected = detail::resolve_output_device(requested, devices);
        if (!selected || !detail::resolve_output_device(selected->display_name, devices))
            return reject_output_selection(requested);
        const auto opened = detail::reusable_open_output(*selected);
        if (program) {
            program_device = open_output_for_edit(opened ? opened->value : selected->display_name,
                lifecycle_lock, project_lock, current);
            if (!current()) return false;
            if (program_device.empty() || (opened && program_device != *opened))
                return reject_output_selection(requested);
        } else if (std::string_view{key} == "ltcDevice") {
            const auto mixer = ensure_device_routing_impl(selected->display_name, selected->display_name,
                opened, nullptr, [&] {
                    return open_output_for_edit(opened ? opened->value : selected->display_name,
                        lifecycle_lock, project_lock, current);
                });
            if (!current()) return false;
            if (mixer.empty()) return reject_output_selection(requested);
            ltc_mixer = mixer;
        }
        *selection = selected->display_name;
    }
    if (patch.contains("defaultOutputDevice") || patch.contains("previewDevice"))
        cancel_prepared_follows();
    bool ltc_device_changed      = false;
    bool default_device_changed  = false;
    bool preview_device_changed  = false;
    bool output_target_changed   = false;
    bool limiter_ceiling_changed = false;
    bool limiter_toggle_changed  = false;
    bool limiter_disabled        = false;
    bool ballistics_changed      = false;
    bool meter_mode_changed      = false;
    bool meter_true_peak         = false;
    bool meter_loudness          = false;
    float new_ceiling_db         = -0.1f;
    audio::MeterBallistics new_ballistics{};
    {
        std::lock_guard lock{mutex_};
        if (!document_.contains("settings") || !document_["settings"].is_object()) {
            document_["settings"] = json::object();
        }
        for (auto& [k, v] : patch.items()) {
            if (k == "ltcDevice")           ltc_device_changed     = true;
            if (k == "defaultOutputDevice") default_device_changed = true;
            if (k == "previewDevice")       preview_device_changed = true;
            if (k == "outputTarget")        output_target_changed  = true;
            if (k == "limiterCeilingDb") {
                limiter_ceiling_changed = true;
                if (v.is_null()) {
                    document_["settings"].erase(k);
                    continue;
                }
            }
            if (k == "disableLimiter") {
                limiter_toggle_changed = true;
                limiter_disabled       = v.is_boolean() ? v.get<bool>() : false;
            }
            if (k == "meterBallistics" || k == "meterBallisticsCustom") {
                ballistics_changed = true;
            }
            // meterMode selects the display unit; outputTarget changes the
            // default unit, so both can flip the effective mode.
            if (k == "meterMode" || k == "outputTarget") {
                meter_mode_changed = true;
            }
            document_["settings"][k] = v;
        }
        if (output_target_changed || limiter_ceiling_changed) {
            const auto levels = compute_output_target_levels(document_["settings"]);
            new_ceiling_db = levels.value("limiterCeilingDb", -0.1f);
            // Keep the embedded outputTargetLevels in sync so every broadcast
            // (settings_patched, full_document) carries the fresh zone colours
            // and ceiling rather than the stale values from before the change.
            document_["settings"]["outputTargetLevels"] = levels;
        }
        if (ballistics_changed) {
            new_ballistics = meter_ballistics_from_settings(document_["settings"]);
        }
        if (meter_mode_changed) {
            const auto mode = effective_meter_mode(document_["settings"]);
            meter_true_peak = mode == "dBTP";
            meter_loudness  = mode == "LUFS";
        }
    }
    // Re-apply device routing when device selections change mid-playback.
    if (ltc_device_changed)     apply_ltc_device_routing({}, &lifecycle_lock, ltc_mixer);
    // Main takes over the reference opened for it.
    if (default_device_changed) apply_program_output(lifecycle_lock, std::exchange(program_device, audio::DeviceId{}));
    if (preview_device_changed) apply_preview_device_change(lifecycle_lock);
    // Apply true-peak limiter ceiling for the chosen output platform.
    if (output_target_changed || limiter_ceiling_changed)
        engine_.set_master_ceiling_db(new_ceiling_db);
    // Enable/disable the limiter live so the change is heard immediately.
    if (limiter_toggle_changed) engine_.set_limiter_enabled(!limiter_disabled);
    // Retune every meter live so the operator sees the new feel immediately.
    if (ballistics_changed)     engine_.set_meter_ballistics(new_ballistics);
    // Gate the true-peak / loudness DSP on the effective display mode.
    if (meter_mode_changed) {
        engine_.set_true_peak_metering(meter_true_peak);
        engine_.set_loudness_metering(meter_loudness);
    }
    if (patch.contains("backupMusicGroup") || patch.contains("keepMusicGoing")) prepare_music_backups();
    return true;
}

bool ProjectState::is_legacy_document(const json& doc) const {
    // Heuristic: v2 always has schema_version >= 2.
    if (doc.contains("schema_version") &&
        doc["schema_version"].is_number() &&
        doc["schema_version"].get<int>() >= 2) {
        return false;
    }
    // Anything else with a `carts` or `playlist` array we treat as 1.x.
    return doc.contains("carts") || doc.contains("playlist") || doc.contains("cues_legacy");
}

json ProjectState::upgrade_legacy_document(const json& legacy) const {
    // Conservative translator: build a v2 doc that mirrors 1.x semantics —
    // each cue routes its source channels straight to the default device's
    // hardware channels 0 and 1 (stereo). Mixer channels are auto-created
    // per-cue so individual fades/gains still apply.
    json out;
    out["schema_version"] = 2;
    out["project_name"]   = legacy.value("name", "Untitled (upgraded)");
    out["media_root"]     = legacy.value("media_root", media_root_.string());
    out["cues"]              = json::array();
    out["mixer_channels"]    = json::array();
    out["item_routes"]       = json::array();
    out["mixer_routes"]      = json::array();
    out["master_assignments"]= json::array();

    auto add_cue = [&](const json& src) {
        json c;
        c["id"]            = src.value("id", "");
        c["display_name"]  = src.value("name", src.value("title", "Cue"));
        c["file_path"]     = src.value("path", src.value("file", ""));
        c["artist"]        = src.value("artist", "");
        c["title"]         = src.value("title", "");
        c["duration_sec"]  = src.value("duration", 0.0);
        c["gain_db"]       = src.value("gain_db", src.value("volume_db", 0.0));
        c["fade_in_ms"]    = src.value("fade_in_ms",  static_cast<long long>(0));
        c["fade_out_ms"]   = src.value("fade_out_ms", static_cast<long long>(0));
        c["ltc_enabled"]        = false;
        c["ltc_fps"]            = 4;
        c["ltc_offset_ns"]      = 0;
        c["ltc_start_timecode"] = "00:00:00:00";
        out["cues"].push_back(std::move(c));
    };
    if (legacy.contains("carts") && legacy["carts"].is_array()) {
        for (auto& it : legacy["carts"]) add_cue(it);
    }
    if (legacy.contains("playlist") && legacy["playlist"].is_array()) {
        for (auto& it : legacy["playlist"]) add_cue(it);
    }
    if (legacy.contains("cues_legacy") && legacy["cues_legacy"].is_array()) {
        for (auto& it : legacy["cues_legacy"]) add_cue(it);
    }

    // Default device → stereo master channels 0 and 1. The engine fills in the
    // actual DeviceId on apply_to_engine_locked() because we don't know it
    // until a device is opened.
    json a0{{"master_channel", 0}, {"device", ""}, {"hw_channel", 0}};
    json a1{{"master_channel", 1}, {"device", ""}, {"hw_channel", 1}};
    out["master_assignments"].push_back(a0);
    out["master_assignments"].push_back(a1);
    return out;
}

bool ProjectState::load_from_json(const json& doc_in, const std::filesystem::path& project_path,
                                  std::chrono::steady_clock::time_point deadline,
                                  const std::string& expected_session, json* loaded_header,
                                  bool require_idle) {
    std::optional<project_file::PreparedDocument> client_document;
    if (project_file::is_client_document(doc_in)) {
        project_file::PreparedDocument prepared;
        std::string preparation_error;
        if (!project_file::prepare_client_document(
                doc_in, std::nullopt, prepared, preparation_error)) {
            Logger::error("ProjectState::load_from_json: {}", preparation_error);
            return false;
        }
        if (!project_path.empty()) relativize_media_paths(prepared.document);
        client_document = std::move(prepared);
    }

    std::string loaded_name;
    std::optional<std::filesystem::path> loaded_media_root;
    decltype(cues_) loaded_cues;
    decltype(mixers_) loaded_mixers;
    decltype(item_routes_) loaded_item_routes;
    decltype(mixer_routes_) loaded_mixer_routes;
    decltype(master_assignments_) loaded_master_assignments;
    if (!client_document) {
        try {
            json doc = doc_in;
            if (is_legacy_document(doc)) {
                Logger::info("ProjectState: detected legacy 1.x document, upgrading.");
                doc = upgrade_legacy_document(doc);
            }

            loaded_name = doc.value("project_name", std::string{"Untitled"});
            if (doc.contains("media_root") && doc["media_root"].is_string()) {
                loaded_media_root = util::utf8_to_path(doc["media_root"].get<std::string>());
            }
            // The project folder always wins: media must live inside it so the project
            // stays portable and we never read media from outside the folder. load()
            // injects the authoritative folderPath (the directory the .dwcue sits
            // in) before calling us, so this overrides any stale stored media_root.
            if (doc.contains("folderPath") && doc["folderPath"].is_string()) {
                const std::string folder = doc["folderPath"].get<std::string>();
                if (!folder.empty()) loaded_media_root = util::utf8_to_path(folder) / "media";
            }

            if (doc.contains("cues") && doc["cues"].is_array()) {
                for (auto& c : doc["cues"]) {
                    CueMeta m;
                    m.id = audio::CueId{c.value("id", std::string{})};
                    m.display_name     = c.value("display_name", "");
                    m.file_path        = util::utf8_to_path(c.value("file_path", std::string{}));
                    m.artist           = c.value("artist", "");
                    m.title            = c.value("title", "");
                    m.duration_seconds = c.value("duration_sec", 0.0);
                    m.gain_db          = c.value("gain_db", 0.0f);
                    m.fade_in_ms  = std::chrono::milliseconds{c.value("fade_in_ms",  (long long)0)};
                    m.fade_out_ms = std::chrono::milliseconds{c.value("fade_out_ms", (long long)0)};
                    m.ltc_enabled          = c.value("ltc_enabled",        false);
                    m.ltc_frame_rate_index = c.value("ltc_fps",            4);
                    m.ltc_offset_ns        = std::chrono::nanoseconds{c.value("ltc_offset_ns", (long long)0)};
                    m.ltc_start_timecode   = c.value("ltc_start_timecode", std::string{"00:00:00:00"});
                    loaded_cues.emplace(m.id.value, std::move(m));
                }
            }
            if (doc.contains("mixer_channels") && doc["mixer_channels"].is_array()) {
                for (auto& m : doc["mixer_channels"]) {
                    MixerChannelMeta mm;
                    mm.id           = audio::MixerChannelId{m.value("id", std::string{})};
                    mm.display_name = m.value("display_name", "");
                    mm.gain_db      = m.value("gain_db", 0.0f);
                    mm.muted        = m.value("muted",   false);
                    mm.soloed       = m.value("soloed",  false);
                    loaded_mixers.emplace(mm.id.value, std::move(mm));
                }
            }
            if (doc.contains("item_routes") && doc["item_routes"].is_array()) {
                for (auto& r : doc["item_routes"]) {
                    loaded_item_routes.push_back(RouteSendV2{
                        r.value("source_channel", (audio::ChannelIndex)0),
                        audio::MixerChannelId{r.value("destination_mixer", std::string{})},
                        r.value("gain_db", 0.0f),
                        r.value("lane", audio::kAllMixerLanes),
                    });
                }
            }
            if (doc.contains("mixer_routes") && doc["mixer_routes"].is_array()) {
                for (auto& r : doc["mixer_routes"]) {
                    loaded_mixer_routes.push_back(MixerToMasterV2{
                        audio::MixerChannelId{r.value("mixer", std::string{})},
                        r.value("master_channel", (audio::MasterChannelIndex)0),
                        r.value("gain_db", 0.0f),
                        r.value("lane", audio::kAllMixerLanes),
                    });
                }
            }
            if (doc.contains("master_assignments") && doc["master_assignments"].is_array()) {
                for (auto& a : doc["master_assignments"]) {
                    loaded_master_assignments.push_back(MasterAssignment{
                        a.value("master_channel", (audio::MasterChannelIndex)0),
                        audio::DeviceId{a.value("device", std::string{})},
                        a.value("hw_channel", (audio::ChannelIndex)0),
                    });
                }
            }
        } catch (const std::exception& ex) {
            Logger::error("ProjectState::load_from_json: {}", ex.what());
            return false;
        }
    }
    auto operation_lock = lock_project_session(expected_session);
    if (!operation_lock.owns_lock()) return false;
    if (std::chrono::steady_clock::now() >= deadline) return false;
    // Quiesce the old mirror without blocking transport control. Project
    // operations are serialized by project_operation_mutex_, and the mirror's
    // document generation check fences stale publication.
    const bool timed_open = deadline != std::chrono::steady_clock::time_point::max();
    // A conditional open may still be refused below; it must not cancel
    // playback intents until it is certain to go ahead.
    const bool conditional_open = timed_open || require_idle;
    if (!conditional_open) {
        std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
        ++playback_intent_revision_;
    }
    bool resume_old_mirror = false;
    {
        std::lock_guard mirror_lock{mirror_mutex_};
        if (std::chrono::steady_clock::now() >= deadline) return false;
        resume_old_mirror = loading_audio_.load(std::memory_order_acquire);
        mirror_cancel_.store(true, std::memory_order_release);
        if (load_thread_.joinable()) load_thread_.join();
        loading_audio_.store(false, std::memory_order_release);
    }
    std::scoped_lock preparation_lock{playback_preparation_mutex_, preview_preparation_mutex_};
    std::lock_guard lifecycle_lock{playback_lifecycle_mutex_};
    // An expired request may have waited for preparation or the old mirror.
    // With the lifecycle lock held no cue can start, so an idle show stays
    // idle until the switch below; a busy one is left exactly as it was.
    if (std::chrono::steady_clock::now() >= deadline ||
        (require_idle && (resume_old_mirror || playback_active()))) {
        if (resume_old_mirror) start_async_mirror();
        return false;
    }
    if (conditional_open) ++playback_intent_revision_;
    {
        std::lock_guard slock{sequencer_mutex_};
        sequenced_items_.clear();
        duck_owners_.clear();
        playback_generations_.cancel_all();
        group_runs_.clear();
    }
    release_device_routings();
    // Canonical .dwcue documents use the camelCase desktop schema. Keep the
    // full document for clients while mirroring its engine-facing state.
    bool had_next = false;
    {
        std::lock_guard lock{mutex_};
        had_next = !next_item_override_.empty();
        next_item_override_.clear();
        next_item_override_manual_ = false;
        next_item_for_go_only_ = false;
        selected_item_uuid_.clear();
        item_trigger_seq_.clear();
    }
    if (client_document) {
        if (client_document->quick_play_migrated)
            Logger::info("ProjectState: migrated legacy slot data to independent QuickPlays.");
        RepairInfo repair{
            client_document->repair.repaired,
            client_document->repair.issues,
        };
        if (repair.repaired) {
            Logger::warn("ProjectState::load_from_json: project repaired ({} issue(s)).",
                         repair.issues.size());
            for (const auto& issue : repair.issues)
                Logger::warn("  - {}", issue);
        }

        {
            std::lock_guard lock{mutex_};
            // Unload any previously-loaded engine cues so we start clean.
            for (auto& [_, id] : item_uuid_to_cue_) engine_.unload_cue(id);
            item_uuid_to_cue_.clear();
            cues_.clear();
            mixers_.clear();
            item_routes_.clear();
            mixer_routes_.clear();
            master_assignments_.clear();

            ++document_generation_;
            ++project_open_revision_;
            project_session_id_ = engine_.new_cue_id().value;
            project_file_path_ = project_path;
            document_ = std::move(client_document->document);
            refresh_group_gains_locked();
            project_name_ = document_.value("name", std::string{"Untitled"});
            update_media_root_from_folder_locked();
            pending_repair_info_ = std::move(repair);
            mark_content_saved_locked();
        }

        // Audio mirroring happens off-thread so the client can render the
        // project immediately. Items not yet loaded into the engine will
        // simply fail play() until ready (rare in practice — by the time the
        // user clicks anything, the first batch is usually done).
        start_async_mirror();
        // Arm the first playable item as "Up Next" so the operator's very first
        // GO fires without a click (#28). Reads the document (available now) and
        // is a no-op if something is already armed / playing. Runs after the
        // async mirror kickoff — cues_ is empty at this instant, so the "nothing
        // on air" guard passes on a fresh open.
        arm_first_item_on_open();
        if (had_next) announce_cleared_next_item();
        if (loaded_header) *loaded_header = header_document();
        return true;
    }

    {
        std::lock_guard lock{mutex_};
        for (auto& [_, id] : item_uuid_to_cue_) engine_.unload_cue(id);
        item_uuid_to_cue_.clear();
        group_gains_.clear();
        cues_ = std::move(loaded_cues);
        mixers_ = std::move(loaded_mixers);
        item_routes_ = std::move(loaded_item_routes);
        mixer_routes_ = std::move(loaded_mixer_routes);
        master_assignments_ = std::move(loaded_master_assignments);
        project_name_ = std::move(loaded_name);
        if (loaded_media_root) media_root_ = std::move(*loaded_media_root);
        ++document_generation_;
        ++project_open_revision_;
        project_session_id_ = engine_.new_cue_id().value;
        project_file_path_ = project_path;
        document_ = default_empty_document();
        if (project_path.has_parent_path()) document_["folderPath"] = util::path_to_utf8(project_path.parent_path());
        pending_repair_info_ = {};
        mark_content_saved_locked();
        apply_audio_settings(engine_, document_["settings"]);
        apply_to_engine_locked();
    }
    if (loaded_header) *loaded_header = header_document();
    return true;
}

bool ProjectState::is_supported_show_document(const json& doc) const {
    const auto has_array = [&doc](const char* key) {
        const auto field = doc.find(key);
        return field != doc.end() && field->is_array();
    };
    if (!doc.is_object()) return false;
    const bool legacy = is_legacy_document(doc) &&
        (has_array("carts") || has_array("playlist") || has_array("cues_legacy"));
    return project_file::is_client_document(doc) || has_array("cues") || legacy;
}

bool ProjectState::load(const std::filesystem::path& path,
                        std::chrono::steady_clock::time_point deadline,
                        const std::string& expected_session, json* loaded_header,
                        bool require_idle) {
    if (std::chrono::steady_clock::now() >= deadline) return false;
    const auto session = expected_session.empty() ? project_session_id() : expected_session;
    if (!project_file::is_native_project(path)) {
        Logger::error("ProjectState::load: native project path must use .dwcue: '{}'",
                      util::path_to_utf8(path));
        return false;
    }
    try {
        std::ifstream f{path};
        if (!f) {
            Logger::error("ProjectState::load: cannot open '{}'", util::path_to_utf8(path));
            return false;
        }
        json doc;
        f >> doc;
        if (std::chrono::steady_clock::now() >= deadline) return false;
        if (!is_supported_show_document(doc)) {
            Logger::error("ProjectState::load: unsupported show document in '{}'", util::path_to_utf8(path));
            return false;
        }
        // The media/ folder always lives next to the .dwcue file, so the
        // project folder is authoritatively the directory the file sits in —
        // regardless of any (possibly stale) folderPath baked into the document
        // the last time it was saved somewhere else. We rewrite it BEFORE
        // load_from_json() because that call kicks off the async engine mirror,
        // which resolves each item's media against folderPath; injecting the
        // real location first is what lets a moved project — or a legacy v1
        // project whose folderPath still points at its original home — resolve
        // its relative "media/..." paths and actually load/play.
        if (path.has_parent_path() && doc.is_object()) {
            doc["folderPath"] = util::path_to_utf8(path.parent_path());
        }
        return load_from_json(doc, path, deadline, session, loaded_header, require_idle);
    } catch (const std::exception& ex) {
        Logger::error("ProjectState::load failed: {}", ex.what());
        return false;
    }
}

RepairInfo ProjectState::repair_project() {
    json doc;
    {
        std::lock_guard lock{mutex_};
        doc = document_;
    }
    auto repaired = project_file::repair_client_document(doc);
    RepairInfo info{repaired.repaired, std::move(repaired.issues)};
    if (info.repaired) {
        std::lock_guard lock{mutex_};
        document_ = std::move(doc);
        refresh_group_gains_locked();
        Logger::info("ProjectState::repair_project: {} issue(s) repaired.", info.issues.size());
    }
    return info;
}

void ProjectState::apply_to_engine_locked() {
    // 1) Register cue files without waiting for Main while holding the project
    //    lock. Missing files stay in the project for the operator to relocate.
    for (auto& [_, c] : cues_) {
        const auto id = engine_.load_cue_no_route(c.file_path, c.id);
        if (!id.empty()) {
            // Cache the lookup once and null-check it — find_cue can return
            // null (e.g. the load raced with an unload) and the previous code
            // dereferenced it up to six times unchecked. (#5)
            auto cue = engine_.find_cue(id);
            if (!cue) continue;
            cue->set_gain_db(c.gain_db);
            cue->set_fade_in (c.fade_in_ms);
            cue->set_fade_out(c.fade_out_ms);
            if (c.ltc_enabled) {
                cue->set_ltc_enabled(true);
                cue->set_ltc_frame_rate(fps_index_to_rate(c.ltc_frame_rate_index));
                cue->set_ltc_offset(c.ltc_offset_ns);
            }
        }
    }
    // 2) Create mixer channels and apply their gain.
    for (auto& [_, mm] : mixers_) {
        auto created = engine_.create_mixer_channel(mm.display_name);
        // (Engine assigns a fresh id; we keep ours as the canonical one. For
        //  full round-trip we'd thread the requested id through engine — left
        //  as a follow-up so the document/engine ids stay in sync.)
        mm.id = created;
        if (auto m = engine_.find_mixer_channel(created)) {
            m->set_gain_db(mm.gain_db);
            m->set_mute (mm.muted);
            m->set_solo (mm.soloed);
        }
    }
    // 3) Re-apply routes.
    for (auto& r : item_routes_) {
        engine_.route_item_source_to_mixer(audio::CueId{}, r.source_channel,
                                           r.destination_mixer, r.gain_db,
                                           r.lane);
    }
    for (auto& r : mixer_routes_) {
        engine_.route_mixer_to_master(r.mixer, r.master_channel, r.gain_db,
                                      r.lane);
    }
    for (auto& a : master_assignments_) {
        // If the document didn't specify a device (e.g. upgraded legacy
        // project), the assignment is deferred — the control server can
        // bind it to the default device on first open.
        if (!a.device.empty()) {
            engine_.assign_master_to_device(a.master_channel, a.device, a.hw_channel);
        }
    }
    if (!cues_.empty()) queue_loaded_routing(document_generation_, /*apply_program=*/false);
}

// ---------------------------------------------------------------------------
// Sequencer — server-side auto-advance, crossfade, ducking restore
// ---------------------------------------------------------------------------
void ProjectState::start_sequencer() {
    sequencer_running_.store(true, std::memory_order_release);
    sequencer_thread_ = std::thread([this]{ sequencer_loop(); });
}

void ProjectState::stop_sequencer() {
    sequencer_running_.store(false, std::memory_order_release);
    if (sequencer_thread_.joinable()) sequencer_thread_.join();
}

void ProjectState::cancel_prepared_follows(const std::string& changed_uuid) {
    std::lock_guard slock{sequencer_mutex_};
    for (auto& item : sequenced_items_) {
        if (!item.prepared_follow || (!changed_uuid.empty() &&
            item.uuid != changed_uuid && item.prepared_target_uuid != changed_uuid)) continue;
        auto armed = audio::PreparedFollow::State::Armed;
        item.prepared_follow->status.compare_exchange_strong(
            armed, audio::PreparedFollow::State::Cancelled, std::memory_order_acq_rel);
    }
}

void ProjectState::sequencer_loop() {
    using namespace std::chrono_literals;

    // Prepare decoder/routing ahead of the boundary; the audio thread alone
    // starts the target on the exact sample. Preparation emits no target audio.
    constexpr double kPrepareFollowSec = 2.0;

    struct PendingAction {
            SequencedItem item;
            enum class Kind {
                PlaybackError, // unexpected decoder read failure; never follow
                NaturalEnd,    // take_natural_end() returned true
                Crossfade,     // start next + fade out current
                BeginStopFade, // begin fading out (item stays until Stopped)
                StopFadeEnded, // stop-fade complete → fire end behavior
                StartNext,     // Start Next marker crossed: start next item,
                               // current keeps playing (or begins marker fade)
                PrepareFollow, // prime a silent target for audio-thread handoff
                FollowStarted, // audio thread crossed the exact end boundary
                Cleanup,       // cue gone; restore ducking, no end behavior
                CustomAction,  // fire one of the item's customActions
            } kind;
            json custom_action{}; // populated only for Kind::CustomAction
            int decoder_result = 0; // populated only for Kind::PlaybackError
    };
    std::vector<PendingAction> deferred;

    while (sequencer_running_.load(std::memory_order_acquire)) {
        std::this_thread::sleep_for(50ms);
        if (!sequencer_running_.load(std::memory_order_acquire)) break;

        auto pending = std::move(deferred);
        deferred.clear();

        {
            std::lock_guard slock{sequencer_mutex_};
            for (auto& si : sequenced_items_) {
                auto pi = engine_.find_cue(si.cue_id);
                if (!pi) {
                    pending.push_back({si, PendingAction::Kind::Cleanup});
                    continue;
                }

                // A decoder failure is terminal but is NOT a natural end. Consume
                // it before every follow/timing check so a failed USB/network read
                // cannot run endBehavior, crossfade, Start Next, or custom actions.
                if (const int decoder_result = pi->take_decode_error();
                    decoder_result != 0) {
                    pending.push_back(
                        {si, PendingAction::Kind::PlaybackError, {}, decoder_result});
                    continue;
                }

                const auto queue_custom_actions = [&] {
                    const double pos = pi->stats().playhead_seconds;
                    const double end = si.effective_end > 0.0 ? std::min(pos, si.effective_end) : pos;
                    for (auto& action : si.custom_actions) {
                        if (action.triggered || action.time_point > end) continue;
                        action.triggered = true;
                        pending.push_back({si, PendingAction::Kind::CustomAction, action.action});
                    }
                };

                if (si.prepared_follow) {
                    const auto follow_state = si.prepared_follow->status.load(
                        std::memory_order_acquire);
                    if (follow_state == audio::PreparedFollow::State::Fired) {
                        queue_custom_actions();
                        pending.push_back({si, PendingAction::Kind::FollowStarted});
                        continue;
                    }
                    if (follow_state == audio::PreparedFollow::State::Cancelled) {
                        si.prepared_follow.reset();
                        si.prepared_target_uuid.clear();
                        si.advance_triggered = false;
                    }
                    // The render callback publishes Fired after both sides of
                    // the boundary. Its source natural-end flag can precede
                    // that store; leave EOF to the handoff while it is armed.
                    if ((follow_state == audio::PreparedFollow::State::Armed ||
                         follow_state == audio::PreparedFollow::State::Firing) &&
                        pi->stats().transport == audio::TransportState::Stopped) continue;
                }

                // Pause freezes all once-only timing work, including actions
                // made due by a seek while the audible playhead is frozen.
                const auto ts = pi->stats().transport;
                if (ts == audio::TransportState::Paused) continue;

                // Deliver the final crossed actions before retiring this play.
                if (pi->take_natural_end()) {
                    queue_custom_actions();
                    pending.push_back({si, PendingAction::Kind::NaturalEnd});
                    continue;
                }

                // Stop-fade completed (transport settled to Stopped).
                if (ts == audio::TransportState::Stopped && si.stop_fade_triggered) {
                    queue_custom_actions();
                    pending.push_back({si, PendingAction::Kind::StopFadeEnded});
                    continue;
                }
                if (ts == audio::TransportState::Stopped) continue;

                const double pos = pi->stats().playhead_seconds;

                queue_custom_actions();

                // Start Next marker: fires once when the playhead crosses it,
                // independent of effective_end (it needs no known duration).
                if (!si.start_next_triggered && si.start_next_time > 0.0 &&
                    pos >= si.start_next_time) {
                    si.start_next_triggered = true;
                    pending.push_back({si, PendingAction::Kind::StartNext});
                    // A marker fade behaves like a begun stop-fade: when the
                    // transport settles to Stopped, the StopFadeEnded path
                    // removes the item (its advance is suppressed below).
                    if (si.start_next_fade_sec > 0.0)
                        si.stop_fade_triggered = true;
                }

                // Timing-based triggers only apply when we know the duration.
                if (si.effective_end <= 0.0) continue;
                const double remaining = si.effective_end - pos;

                const bool plain_follow = si.end_frame > 0 && si.crossfade_sec <= 0.0 &&
                    si.stop_fade_sec <= 0.0 && si.start_next_time <= 0.0;
                const double until_next = si.start_next_time > 0.0 ? si.start_next_time - pos
                                                                  : remaining - si.crossfade_sec;
                // A QuickPlay never pre-arms the playlist cue it will follow into:
                // GO and Up Next stay entirely the operator's until it ends.
                if (!si.quick_play && !si.follow_suppressed &&
                    !si.continue_armed && !si.advance_triggered && !si.start_next_triggered && remaining > 0.0 &&
                    until_next <= kPrepareFollowSec &&
                    (si.end_action == "next" ||
                     (plain_follow && (si.end_action == "goto-item" || si.end_action == "goto-index")))) {
                    si.advance_triggered = true;
                    pending.push_back({si, PendingAction::Kind::PrepareFollow});
                }

                if (!si.crossfade_triggered && si.crossfade_sec > 0.0 &&
                    remaining <= si.crossfade_sec && remaining > 0.0) {
                    si.crossfade_triggered = true;
                    pending.push_back({si, PendingAction::Kind::Crossfade});
                } else if (!si.stop_fade_triggered && si.stop_fade_sec > 0.0 &&
                           si.crossfade_sec <= 0.0 &&
                           remaining <= si.stop_fade_sec && remaining > 0.0) {
                    si.stop_fade_triggered = true;
                    pending.push_back({si, PendingAction::Kind::BeginStopFade});
                }
            }

            std::erase_if(crossfade_tails_, [&](CrossfadeTail& tail) {
                if (!playback_generations_.is_current(tail.uuid, tail.playback_generation)) return true;
                const auto pi = engine_.find_cue(tail.cue_id);
                if (!pi) {
                    (void)playback_generations_.claim_terminal(tail.uuid, tail.playback_generation);
                    return true;
                }
                const auto transport = pi->stats().transport;
                if (transport == audio::TransportState::Paused) return false;
                const double pos = pi->stats().playhead_seconds;
                const double end = tail.effective_end > 0.0 ? std::min(pos, tail.effective_end) : pos;
                bool queued = false;
                for (auto& action : tail.custom_actions) {
                    if (action.triggered || action.time_point > end) continue;
                    action.triggered = true;
                    queued = true;
                    SequencedItem source;
                    source.uuid = tail.uuid;
                    source.cue_id = tail.cue_id;
                    source.playback_generation = tail.playback_generation;
                    pending.push_back({std::move(source), PendingAction::Kind::CustomAction, action.action});
                }
                const bool finished = transport == audio::TransportState::Stopped ||
                    std::all_of(tail.custom_actions.begin(), tail.custom_actions.end(),
                                [](const ScheduledCustomAction& action) { return action.triggered; });
                // Actions queued this tick are checked against the generation,
                // so it is retired on a later tick.
                if (!finished || queued) return false;
                (void)playback_generations_.claim_terminal(tail.uuid, tail.playback_generation);
                return true;
            });
        }

        // Execute pending actions with the sequencer lock released. Playback
        // lifecycle serialization below fences each copied action from replay
        // and cancellation; exceptions remain isolated per action.
        for (auto& p : pending) {
            // A replay/stop/remove may have replaced or cancelled this source
            // after the action was copied above. Serialize validation and the
            // complete side effect against those lifecycle changes so stale
            // work can neither stop the new play nor advance from the old one.
            std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
            const bool terminal =
                p.kind == PendingAction::Kind::PlaybackError ||
                p.kind == PendingAction::Kind::NaturalEnd ||
                p.kind == PendingAction::Kind::StopFadeEnded ||
                p.kind == PendingAction::Kind::FollowStarted ||
                p.kind == PendingAction::Kind::Cleanup;
            {
                std::lock_guard slock{sequencer_mutex_};
                if (!playback_generations_.is_current(
                        p.item.uuid, p.item.playback_generation)) continue;
                const auto source = engine_.find_cue(p.item.cue_id);
                if (p.kind != PendingAction::Kind::PlaybackError && source &&
                    source->stats().transport == audio::TransportState::Paused) {
                    deferred.push_back(p);
                    continue;
                }
                if (terminal) {
                    if (!playback_generations_.claim_terminal(
                            p.item.uuid, p.item.playback_generation)) continue;
                    // Cue to Continue may have been armed, un-armed or cancelled
                    // after collecting EOF; the live entry is the operator's last word.
                    const auto current = std::find_if(sequenced_items_.begin(), sequenced_items_.end(),
                        [&](const SequencedItem& item) {
                            return item.uuid == p.item.uuid &&
                                   item.playback_generation == p.item.playback_generation;
                        });
                    if (current != sequenced_items_.end()) {
                        p.item.continue_armed = current->continue_armed;
                        p.item.continue_to_play_next = current->continue_to_play_next;
                        p.item.continue_target_uuid = current->continue_target_uuid;
                        p.item.follow_suppressed = current->follow_suppressed;
                    }
                    std::erase_if(sequenced_items_, [&](const SequencedItem& item) {
                        return item.uuid == p.item.uuid &&
                               item.playback_generation == p.item.playback_generation;
                    });
                }
            }
            const auto follow_cancelled = [&] {
                std::lock_guard slock{sequencer_mutex_};
                return std::any_of(sequenced_items_.begin(), sequenced_items_.end(), [&](const SequencedItem& item) {
                    return item.uuid == p.item.uuid && item.playback_generation == p.item.playback_generation &&
                           item.follow_suppressed;
                });
            };
          try {
            switch (p.kind) {
            case PendingAction::Kind::PlaybackError: {
                // Restore any gains this cue ducked, but deliberately do not call
                // handle_item_ended(lifecycle_lock, ): decoder failure must never execute a follow
                // action or arm the next cue.
                cancel_group_runs_for_item(p.item.uuid);
                release_duck_owners(p.item);

                double playhead_seconds = 0.0;
                if (auto pi = engine_.find_cue(p.item.cue_id))
                    playhead_seconds = pi->stats().playhead_seconds;

                std::function<void(const json&)> cb;
                {
                    std::lock_guard lock{mutex_};
                    cb = ui_state_broadcaster_;
                }
                Logger::error(
                    "PLAYBACK ERROR: item='{}' cue='{}' decoder_result={} at {:.3f}s; "
                    "follow action suppressed",
                    p.item.uuid, p.item.cue_id.value, p.decoder_result,
                    playhead_seconds);
                if (cb) {
                    cb(json{
                        {"type",             "playback_error"},
                        {"code",             "decoder_read_failed"},
                        {"item_uuid",        p.item.uuid},
                        {"cue_id",           p.item.cue_id.value},
                        {"playhead_seconds", playhead_seconds},
                        {"decoder_result",   p.decoder_result},
                    });
                }
                break;
            }

            case PendingAction::Kind::NaturalEnd:
            case PendingAction::Kind::StopFadeEnded:
                handle_item_ended(lifecycle_lock, p.item);
                break;

            case PendingAction::Kind::Crossfade: {
                // Collected before the operator cancelled this pass's follow.
                if (follow_cancelled()) break;
                const bool buffered = p.item.end_action == "next" && !music_backup_for(p.item.uuid).empty();
                const auto next_uuid = resolve_advance_target(p.item.uuid, buffered);
                // Start the incoming cue before committing the outgoing fade:
                // a missing/loading target must leave this follow retryable.
                // Skip if the operator already started the next item manually —
                // restarting it mid-play is never what a crossfade means.
                const bool started = !next_uuid.empty() &&
                    (item_on_air(next_uuid) || trigger_sequence_item(lifecycle_lock,
                        p.item.uuid, next_uuid, p.item.crossfade_sec, p.item.cue_id, false, buffered));
                if (!started) {
                    std::lock_guard slock{sequencer_mutex_};
                    for (auto& item : sequenced_items_) {
                        if (item.uuid == p.item.uuid &&
                            item.playback_generation == p.item.playback_generation)
                            item.crossfade_triggered = false;
                    }
                    break;
                }
                release_duck_owners(p.item);
                if (auto pi = engine_.find_cue(p.item.cue_id)) {
                    pi->stop_with_fade(std::chrono::milliseconds{
                        static_cast<long long>(p.item.crossfade_sec * 1000.0)});
                }
                std::lock_guard slock{sequencer_mutex_};
                const auto live = std::find_if(sequenced_items_.begin(), sequenced_items_.end(),
                    [&](const SequencedItem& item) {
                        return item.uuid == p.item.uuid && item.playback_generation == p.item.playback_generation;
                    });
                CrossfadeTail tail{p.item.uuid, p.item.cue_id, p.item.playback_generation, p.item.effective_end, {}};
                if (live != sequenced_items_.end()) {
                    for (auto& action : live->custom_actions)
                        if (!action.triggered) tail.custom_actions.push_back(std::move(action));
                }
                if (!tail.custom_actions.empty()) crossfade_tails_.push_back(std::move(tail));
                else (void)playback_generations_.claim_terminal(p.item.uuid, p.item.playback_generation);
                std::erase_if(sequenced_items_, [&](const SequencedItem& item) {
                    return item.uuid == p.item.uuid &&
                           item.playback_generation == p.item.playback_generation;
                });
                break;
            }

            case PendingAction::Kind::StartNext: {
                if (follow_cancelled()) break;
                const bool buffered = p.item.end_action == "next" && !music_backup_for(p.item.uuid).empty();
                const auto next_uuid = resolve_advance_target(p.item.uuid, buffered);
                const bool started = !next_uuid.empty() &&
                    (item_on_air(next_uuid) || trigger_sequence_item(lifecycle_lock,
                        p.item.uuid, next_uuid, -1.0, p.item.cue_id, false, buffered));
                {
                    std::lock_guard slock{sequencer_mutex_};
                    for (auto& item : sequenced_items_) {
                        if (item.uuid != p.item.uuid ||
                            item.playback_generation != p.item.playback_generation) continue;
                        if (started) item.ducked.clear();
                        else {
                            item.start_next_triggered = false;
                            if (p.item.start_next_fade_sec > 0.0)
                                item.stop_fade_triggered = false;
                        }
                    }
                }
                if (!started) break;
                release_duck_owners(p.item);
                // Optional radio-style tail: begin fading this cue out at
                // the marker (over its fadeOutDuration). Without it the cue
                // simply plays on to its natural end underneath the next one.
                if (p.item.start_next_fade_sec > 0.0) {
                    if (auto pi = engine_.find_cue(p.item.cue_id)) {
                        pi->stop_with_fade(std::chrono::milliseconds{
                            static_cast<long long>(
                                p.item.start_next_fade_sec * 1000.0)});
                    }
                }
                break;
            }

            case PendingAction::Kind::FollowStarted: {
                release_duck_owners(p.item);
                const auto& follow = p.item.prepared_follow;
                // An operator may have replayed/replaced the target after the
                // audio handoff. Never overwrite that newer playback instance.
                if (follow && follow->target->playback_revision() == follow->target_revision) {
                    (void)trigger_sequence_item(lifecycle_lock, p.item.uuid, p.item.prepared_target_uuid,
                                               -1.0, p.item.cue_id, true);
                }
                complete_group_runs_for_item(lifecycle_lock, p.item.uuid);
                break;
            }

            case PendingAction::Kind::PrepareFollow: {
                const auto source_still_follows = [&] {
                    std::lock_guard slock{sequencer_mutex_};
                    return std::any_of(sequenced_items_.begin(), sequenced_items_.end(), [&](const SequencedItem& item) {
                        return item.uuid == p.item.uuid && item.playback_generation == p.item.playback_generation &&
                               !item.continue_armed;
                    });
                };
                if (!source_still_follows()) break;
                const auto backup = p.item.end_action == "next" ? music_backup_for(p.item.uuid) : std::string{};
                const bool buffered = !backup.empty();
                const auto next_uuid = resolve_advance_target(p.item.uuid, buffered);
                const bool plain_follow = p.item.end_frame > 0 && p.item.crossfade_sec <= 0.0 &&
                    p.item.stop_fade_sec <= 0.0 && p.item.start_next_time <= 0.0;
                if (buffered && p.item.music_warm_target != next_uuid)
                    prepare_music_target(next_uuid);
                if (buffered && backup != next_uuid && p.item.music_warm_backup != backup)
                    prepare_music_target(backup);
                std::shared_ptr<audio::PreparedFollow> follow;
                // Groups/actions, unavailable media and a self-target retain
                // the ordinary control-thread EOF follow (up to one poll late).
                if (plain_follow && engine_.is_running() && next_uuid != p.item.uuid && !item_on_air(next_uuid)) {
                    if (const auto target_id = item_to_cue_id(next_uuid);
                        target_id && play_item_impl(lifecycle_lock, next_uuid, -1.0, p.item.cue_id, -1.0,
                            buffered ? ItemPlayPhase::PrepareBuffered : ItemPlayPhase::Prepare) &&
                        resolve_advance_target(p.item.uuid, buffered) == next_uuid && source_still_follows()) {
                        follow = engine_.schedule_follow(p.item.cue_id, *target_id, p.item.end_frame);
                    }
                }
                std::lock_guard slock{sequencer_mutex_};
                for (auto& item : sequenced_items_) {
                    if (item.uuid != p.item.uuid ||
                        item.playback_generation != p.item.playback_generation) continue;
                    item.advance_triggered = static_cast<bool>(follow) || (!plain_follow && !buffered);
                    if (buffered) {
                        item.music_warm_target = next_uuid;
                        item.music_warm_backup = backup;
                    }
                    item.prepared_follow = std::move(follow);
                    item.prepared_target_uuid = item.prepared_follow ? next_uuid : std::string{};
                    break;
                }
                break;
            }

            case PendingAction::Kind::BeginStopFade:
                if (auto pi = engine_.find_cue(p.item.cue_id)) {
                    pi->stop_with_fade(std::chrono::milliseconds{
                        static_cast<long long>(p.item.stop_fade_sec * 1000.0)});
                }
                break;

            case PendingAction::Kind::Cleanup:
                release_duck_owners(p.item);
                break;

            case PendingAction::Kind::CustomAction:
                execute_custom_action(lifecycle_lock, p.custom_action);
                break;
            }
          } catch (const std::exception& e) {
            Logger::warn("sequencer action (item '{}') threw: {}", p.item.uuid, e.what());
          }
        }


        // Retired crossfade/replacement tails have no sequencer entry left to report their end.
        std::unique_lock lifecycle_lock{playback_lifecycle_mutex_};
        std::vector<std::string> untracked_group_items;
        {
            std::lock_guard slock{sequencer_mutex_};
            if (!group_runs_.empty()) {
                std::unordered_set<std::string> tracked;
                for (const auto& item : sequenced_items_) tracked.insert(item.uuid);
                for (const auto& run : group_runs_) {
                    if (!run.descendants.empty() && std::none_of(
                            run.descendants.begin(), run.descendants.end(),
                            [&](const std::string& uuid) { return tracked.contains(uuid); }))
                        untracked_group_items.push_back(run.descendants.back());
                }
            }
        }
        for (const auto& uuid : untracked_group_items) {
            try { complete_group_runs_for_item(lifecycle_lock, uuid); }
            catch (const std::exception& e) { Logger::warn("group completion (item '{}') threw: {}", uuid, e.what()); }
        }
    }
}

// ---------------------------------------------------------------------------
// Custom-action dispatcher — fired by the sequencer when an item's playhead
// crosses a customAction.timePoint. Server-side action types are executed
// directly; http-request is queued by the control server's bounded worker.
// ---------------------------------------------------------------------------
void ProjectState::execute_custom_action(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const json& action) {
    if (!action.is_object()) return;
    const std::string type = action.value("type", "");

    if (type == "play-item") {
        const auto u = action.value("uuid", std::string{});
        if (!u.empty()) trigger_item_impl(lifecycle_lock, u, -1.0, audio::CueId{}, true, {});
    }
    else if (type == "play-index") {
        // index is an array path through the items tree. Resolve under lock.
        std::vector<int> idx;
        if (action.contains("index") && action["index"].is_array()) {
            for (const auto& v : action["index"]) {
                if (v.is_number_integer()) idx.push_back(v.get<int>());
            }
        }
        std::string target_uuid;
        {
            std::lock_guard lock{mutex_};
            const json* arr = document_.contains("items") ? &document_["items"] : nullptr;
            const json* current = nullptr;
            for (std::size_t depth = 0; depth < idx.size() && arr && arr->is_array(); ++depth) {
                const int i = idx[depth];
                if (i < 0 || i >= static_cast<int>(arr->size())) { current = nullptr; break; }
                current = &(*arr)[i];
                if (depth + 1 < idx.size()) {
                    if (current->value("type", std::string{}) == "group" &&
                        current->contains("children")) {
                        arr = &(*current)["children"];
                    } else { current = nullptr; break; }
                }
            }
            if (current && current->is_object())
                target_uuid = current->value("uuid", std::string{});
        }
        if (!target_uuid.empty()) trigger_item_impl(lifecycle_lock, target_uuid, -1.0, audio::CueId{}, true, {});
    }
    else if (type == "stop-all") {
        stop_all_cues(0);
    }
    else if (type == "http-request") {
        // Keep network I/O off this sequencer thread.
        std::function<void(const json&)> handler;
        {
            std::lock_guard lock{mutex_};
            handler = external_action_handler_;
        }
        if (handler) {
            try { handler(action); } catch (...) {}
        } else {
            Logger::warn("custom action http-request: no handler installed");
        }
    }
    else {
        Logger::warn("custom action: unknown type '{}'", type);
    }
}

void ProjectState::cancel_group_runs_for_item(
    const std::string& uuid,
    const std::vector<std::uint64_t>& preserved_generations) {
    std::lock_guard lock{sequencer_mutex_};
    group_runs_.erase(
        std::remove_if(group_runs_.begin(), group_runs_.end(),
            [&](const GroupRun& run) {
                const bool targets_run = run.group_uuid == uuid ||
                    std::find(run.descendants.begin(), run.descendants.end(), uuid) !=
                        run.descendants.end();
                const bool preserved = std::find(preserved_generations.begin(),
                    preserved_generations.end(), run.generation) != preserved_generations.end();
                return targets_run && !preserved;
            }),
        group_runs_.end());
}

std::vector<std::uint64_t> ProjectState::prepare_group_sequence_transition(
    const std::string& source_uuid, const std::string& target_uuid, bool commit) {
    std::vector<std::uint64_t> preserved;
    std::lock_guard lock{sequencer_mutex_};
    group_runs_.erase(
        std::remove_if(group_runs_.begin(), group_runs_.end(),
            [&](const GroupRun& run) {
                const bool owns_source = std::find(run.descendants.begin(), run.descendants.end(),
                                                   source_uuid) != run.descendants.end();
                if (!owns_source) return false;
                const bool owns_target = std::find(run.descendants.begin(), run.descendants.end(),
                                                   target_uuid) != run.descendants.end();
                if (owns_target) preserved.push_back(run.generation);
                return commit && !owns_target;
            }),
        group_runs_.end());
    return preserved;
}

bool ProjectState::trigger_sequence_item(std::unique_lock<std::recursive_mutex>& lifecycle_lock,
    const std::string& source_uuid, const std::string& target_uuid,
    double fade_in_override_sec, const audio::CueId& exclude_from_ducking,
    bool already_started, bool buffered) {
    const auto preserved = prepare_group_sequence_transition(source_uuid, target_uuid, !buffered);
    const bool started = trigger_item_impl(lifecycle_lock, target_uuid, fade_in_override_sec, exclude_from_ducking,
                                           true, preserved, already_started, buffered);
    // A refused buffered target leaves the source group's authored ending intact.
    if (started && buffered) (void)prepare_group_sequence_transition(source_uuid, target_uuid);
    return started;
}

void ProjectState::complete_group_runs_for_item(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const std::string& completed_uuid) {
    const auto intent = playback_intent_revision_;
    const auto generation = document_generation_;
    std::string completed = completed_uuid;
    for (;;) {
        std::optional<GroupRun> candidate;
        {
            std::lock_guard lock{sequencer_mutex_};
            for (const auto& run : group_runs_) {
                if (std::find(run.descendants.begin(), run.descendants.end(), completed) ==
                    run.descendants.end()) continue;
                if (!candidate || run.descendants.size() < candidate->descendants.size())
                    candidate = run;
            }
        }
        if (!candidate) return;
        bool active = false;
        for (const auto& descendant : candidate->descendants) {
            const auto id = item_to_cue_id(descendant);
            const auto cue = id ? engine_.find_cue(*id) : nullptr;
            if (!cue) continue;
            const auto stats = cue->stats();
            if (stats.decode_error) {
                cancel_group_runs_for_item(descendant);
                Logger::warn("Group '{}' canceled after decoder failure in '{}'", candidate->group_uuid, descendant);
                return;
            }
            if (stats.transport != audio::TransportState::Stopped) { active = true; break; }
        }
        if (active) return;
        // A group that plays its children in turn has finished only when the
        // child holding the cue that ended is its last. One before it ending
        // on Nothing waits for the operator's GO: the run ends there, without
        // the group's own end action (which used to start the next child, or
        // whatever was armed, by itself).
        bool finished = true;
        {
            std::lock_guard lock{mutex_};
            const json* group = nullptr;
            for_each_item(document_, [&](json& item, const std::string&) {
                if (item.value("uuid", std::string{}) == candidate->group_uuid) group = &item;
            });
            const bool play_all = group && group->contains("startBehavior") && (*group)["startBehavior"].is_object() &&
                json_get_or((*group)["startBehavior"], "action", std::string{}) == "play-all";
            if (group && !play_all && group->contains("children") && (*group)["children"].is_array()) {
                const auto holds = [&](const auto& self, const json& node) -> bool {
                    if (json_get_or(node, "uuid", std::string{}) == completed) return true;
                    if (node.contains("children") && node["children"].is_array())
                        for (const auto& child : node["children"]) if (self(self, child)) return true;
                    return false;
                };
                const auto& children = (*group)["children"];
                for (std::size_t i = 0; i < children.size(); ++i)
                    if (holds(holds, children[i])) finished = i + 1 == children.size();
            }
        }
        {
            std::lock_guard lock{sequencer_mutex_};
            const auto before = group_runs_.size();
            group_runs_.erase(
                std::remove_if(group_runs_.begin(), group_runs_.end(),
                    [&](const GroupRun& run) {
                        return run.group_uuid == candidate->group_uuid &&
                               run.generation == candidate->generation;
                    }), group_runs_.end());
            if (group_runs_.size() == before) return;
        }
        if (!finished) return;
        if (handle_linked_media_finished(lifecycle_lock, candidate->group_uuid)) return;

        const auto backup = candidate->end_action == "next" ? music_backup_for(candidate->group_uuid) : std::string{};
        std::string target;
        if (candidate->end_action == "next") {
            // The group's own Play Next goes after the group. Only an Up Next
            // the operator armed by hand takes precedence; one the server
            // armed itself from a child's Nothing points inside the group or
            // at the top of the show, never where the group continues.
            target = resolve_advance_target(candidate->group_uuid, /*manual_override_only=*/true);
        } else if (candidate->end_action == "goto-item") {
            target = candidate->target_uuid;
        } else if (candidate->end_action == "goto-index" &&
                   !candidate->target_index.empty()) {
            std::lock_guard lock{mutex_};
            target = resolve_index_path_locked(candidate->target_index);
        }
        const bool explicit_target = candidate->end_action == "goto-item" ||
                                     candidate->end_action == "goto-index";
        const bool buffered = !backup.empty();
        const bool target_failed =
            (explicit_target && target.empty()) ||
            target == candidate->group_uuid ||
            (!target.empty() && !(buffered && item_on_air(target)) &&
                !trigger_item_impl(lifecycle_lock, target, -1.0, audio::CueId{}, true, {}, false, buffered));
        if (intent != playback_intent_revision_ || generation != document_generation_) return;
        if (candidate->end_action == "next" && (target.empty() || target_failed) &&
            start_music_backup(lifecycle_lock, candidate->group_uuid, target)) return;
        if (intent != playback_intent_revision_ || generation != document_generation_) return;
        if (target_failed || (buffered && target.empty())) {
            cancel_group_runs_for_item(candidate->group_uuid);
            Logger::warn("GROUP END: target '{}' was not ready; group '{}' completed",
                         target, candidate->group_uuid);
            std::function<void(const json&)> cb;
            {
                std::lock_guard lock{mutex_};
                cb = ui_state_broadcaster_;
            }
            if (cb) cb(json{{"type", "playback_error"},
                            {"code", buffered ? "sequence_ended" : "sequence_target_invalid"},
                            {"message", buffered ? "Backup music unavailable. Check Up Next and press GO."
                                                 : "Group end target unavailable. Check Up Next and press GO."},
                            {"item_uuid", candidate->group_uuid},
                            {"target_uuid", target}});
            return;
        }
        completed = candidate->group_uuid;
    }
}
void ProjectState::set_external_action_handler(std::function<void(const json&)> h) {
    std::lock_guard lock{mutex_};
    external_action_handler_ = std::move(h);
}

bool ProjectState::item_on_air(const std::string& uuid) {
    audio::CueId cue;
    {
        std::lock_guard lock{mutex_};
        auto it = item_uuid_to_cue_.find(uuid);
        if (it == item_uuid_to_cue_.end()) return false;
        cue = it->second;
    }
    if (auto pi = engine_.find_cue(cue)) {
        const auto ts = pi->stats().transport;
        return ts == audio::TransportState::Playing  ||
               ts == audio::TransportState::FadingIn ||
               ts == audio::TransportState::FadingOut ||
               ts == audio::TransportState::Paused;
    }
    return false;
}
void ProjectState::apply_duck_owner(
    detail::PlaybackGenerationFence::Generation owner,
    const audio::CueId& target, float target_linear,
    double attack_seconds, double release_seconds) {
    float before = 1.0f;
    float after = 1.0f;
    bool was_active = false;
    {
        std::lock_guard lock{sequencer_mutex_};
        auto& owners = duck_owners_[target.value];
        was_active = !owners.empty();
        for (const auto& [_, value] : owners)
            before = std::min(before, value.target_linear);
        owners[owner] = DuckOwner{target_linear, release_seconds};
        for (const auto& [_, value] : owners)
            after = std::min(after, value.target_linear);
    }
    if (!was_active || after < before) {
        if (auto cue = engine_.find_cue(target)) {
            cue->set_duck_gain_linear(after, std::chrono::milliseconds{
                static_cast<long long>(attack_seconds * 1000.0)}, true);
        }
    }
}

void ProjectState::release_duck_owners(const SequencedItem& item) {
    for (const auto& entry : item.ducked) {
        float before = 1.0f;
        float after = 1.0f;
        bool removed = false;
        bool active = false;
        {
            std::lock_guard lock{sequencer_mutex_};
            auto target = duck_owners_.find(entry.cue_id.value);
            if (target == duck_owners_.end()) continue;
            for (const auto& [_, value] : target->second)
                before = std::min(before, value.target_linear);
            removed = target->second.erase(item.playback_generation) != 0;
            for (const auto& [_, value] : target->second)
                after = std::min(after, value.target_linear);
            active = !target->second.empty();
            if (target->second.empty()) duck_owners_.erase(target);
        }
        if (removed && (!active || after > before)) {
            if (auto cue = engine_.find_cue(entry.cue_id)) {
                cue->set_duck_gain_linear(after, std::chrono::milliseconds{
                    static_cast<long long>(item.duck_release_sec * 1000.0)}, active);
            }
        }
    }
}

std::string ProjectState::resolve_advance_target(const std::string& source_uuid, bool manual_override_only) {
    if (auto quick_play_target = quick_play_advance_target(source_uuid)) return *quick_play_target;
    std::lock_guard lock{mutex_};
    return !next_item_for_go_only_ && !next_item_override_.empty() &&
        (!manual_override_only || next_item_override_manual_)
        ? next_item_override_
        : resolve_next_item_locked(source_uuid);
}

std::string ProjectState::music_backup_for(const std::string& source_uuid) {
    std::lock_guard lock{mutex_};
    std::string backup;
    const auto settings = document_.find("settings");
    const auto pick_backup = [&](const auto& self, const json& siblings, const json* parent) -> bool {
        if (!siblings.is_array()) return false;
        for (const auto& item : siblings) {
            const bool group = json_get_or(item, "type", std::string{}) == "group";
            const auto uuid = json_get_or(item, "uuid", std::string{});
            if (uuid == source_uuid) {
                const auto* scope = group ? &item : parent;
                if (scope && !is_quick_play_cue(item) && json_get_or(*scope, "keepMusicGoing", false)) {
                    backup = json_get_or(*scope, "backupMusicGroup", std::string{});
                    if (backup.empty() && settings != document_.end())
                        backup = json_get_or(*settings, "backupMusicGroup", std::string{});
                    if (backup == uuid) backup.clear();
                }
                return true;
            }
            if (group && item.contains("children") && self(self, item["children"], &item)) {
                if (uuid == backup) backup.clear();
                return true;
            }
        }
        return false;
    };
    if (document_.contains("items"))
        pick_backup(pick_backup, document_["items"], settings == document_.end() ? nullptr : &*settings);
    return backup;
}

bool ProjectState::start_music_backup(std::unique_lock<std::recursive_mutex>& lifecycle_lock,
                                      const std::string& source_uuid, const std::string& missed_target) {
    const auto backup = music_backup_for(source_uuid);
    if (backup.empty() || backup == missed_target) return false;
    std::string missed_name;
    std::string backup_name;
    std::function<void(const json&)> notify;
    {
        std::lock_guard lock{mutex_};
        // Only playlist music that plays on covers the ending. A paused cue or
        // one fading out leaves Program silent, and a QuickPlay is a one-off
        // over the top: when it ends the room would fall silent.
        constexpr auto plays_on = [](const std::shared_ptr<audio::PlaybackItem>& item) {
            if (!item) return false;
            const auto transport = item->stats().transport;
            return transport == audio::TransportState::Playing || transport == audio::TransportState::FadingIn;
        };
        std::unordered_set<std::string> quick_plays;
        for_each_item(document_, [&](json& item, const std::string&) {
            if (is_quick_play_cue(item)) quick_plays.insert(item.value("uuid", std::string{}));
        });
        for (const auto& [uuid, cue] : item_uuid_to_cue_) {
            if (!quick_plays.contains(uuid) && plays_on(engine_.find_cue(cue)))
                return true; // Another Program cue covers the ending.
        }
        for_each_item(document_, [&](json& item, const std::string&) {
            const auto uuid = item.value("uuid", std::string{});
            if (uuid == missed_target) missed_name = item.value("displayName", uuid);
            if (item.value("type", std::string{}) == "group" && uuid == backup)
                backup_name = item.value("displayName", backup);
        });
        if (backup_name.empty()) return false;
        notify = ui_state_broadcaster_;
    }
    const auto intent = playback_intent_revision_;
    const auto generation = document_generation_;
    if (!trigger_sequence_item(lifecycle_lock, source_uuid, backup, -1.0, {}, false, true) ||
        intent != playback_intent_revision_ || generation != document_generation_) return false;
    if (!missed_target.empty()) {
        if (next_item_override().empty())
            (void)set_next_item_override(missed_target, /*manual=*/true);
        std::lock_guard lock{mutex_};
        if (next_item_override_ == missed_target) next_item_for_go_only_ = true;
    }
    if (notify) notify(json{{"type", "playback_error"}, {"code", "music_backup"},
        {"message", "Backup music: " + backup_name +
            (missed_target.empty() ? "." : ". " + (missed_name.empty() ? missed_target : missed_name) +
                                            " unavailable. Check Up Next before GO.")},
        {"item_uuid", source_uuid}, {"target_uuid", backup}});
    return true;
}

// ---------------------------------------------------------------------------
// Server-authoritative "Up Next" arming for cues with no end behaviour (#28).
// Mirrors the logic that used to live in the client's useAudioEngine so that,
// with multiple clients connected, the next-item arming is decided once by the
// authoritative server and fanned out to every client via next_item_set.
// ---------------------------------------------------------------------------
void ProjectState::arm_next_after_stop(const std::string& stopped_uuid,
                                       bool was_manual) {
    if (stopped_uuid.empty()) return;

    std::string next_to_arm;
    {
        std::lock_guard lock{mutex_};

        // Setting gate for cues with no ending (default ON — undefined/true
        // both enable).
        bool cue_next_without_ending = true;
        if (document_.contains("settings") && document_["settings"].is_object()) {
            const auto& s = document_["settings"];
            if (s.contains("autoCueNextWithoutEndBehavior") &&
                s["autoCueNextWithoutEndBehavior"].is_boolean() &&
                !s["autoCueNextWithoutEndBehavior"].get<bool>()) cue_next_without_ending = false;
        }

        // An arming the OPERATOR made wins — never clobber it. An arming the
        // server derived itself is fair game: it goes stale as soon as playback
        // moves somewhere it didn't predict (most visibly when the operator
        // jumps into a group, where the old blanket "any arming wins" check
        // meant the group's 2nd child was never armed once its 1st finished).
        if (!next_item_override_.empty() && next_item_override_manual_) return;

        // Only arm once nothing else is on air (e.g. don't fire mid-crossfade).
        // The just-stopped cue is ignored: on a manual stop it may still be
        // fading out, and arming is only a pointer (no playback), so its tail
        // must not block the advance.
        audio::CueId stopped_cue;
        {
            auto it = item_uuid_to_cue_.find(stopped_uuid);
            if (it != item_uuid_to_cue_.end()) stopped_cue = it->second;
        }
        // An active card is on air even though it has no audio engine cue.
        if (!active_card_uuid_.empty()) return;
        // A QuickPlay is an anytime trigger outside the playlist. One playing
        // over the tail of this cue must not stop the playlist from queueing
        // its next cue: the operator would be left with nothing on GO, and a
        // QuickPlay ending on Play Next would have nowhere to hand over to.
        std::vector<audio::CueId> quick_play_cues;
        for_each_item(document_, [&](json& item, const std::string&) {
            if (!is_quick_play_cue(item)) return;
            const auto cue = item_uuid_to_cue_.find(item.value("uuid", std::string{}));
            if (cue != item_uuid_to_cue_.end()) quick_play_cues.push_back(cue->second);
        });
        for (auto& [_, c] : cues_) {
            if (c.id == stopped_cue) continue;
            if (std::find(quick_play_cues.begin(), quick_play_cues.end(), c.id) != quick_play_cues.end()) continue;
            if (auto pi = engine_.find_cue(c.id)) {
                const auto ts = pi->stats().transport;
                if (ts == audio::TransportState::Playing  ||
                    ts == audio::TransportState::FadingIn ||
                    ts == audio::TransportState::FadingOut||
                    ts == audio::TransportState::Paused) return;
            }
        }

        // Locate the stopped item and confirm it has no end behaviour.
        json* found = nullptr;
        std::vector<int> stopped_path;
        std::function<void(json&, std::vector<int>&)> walk;
        walk = [&](json& arr, std::vector<int>& path) {
            if (found || !arr.is_array()) return;
            for (std::size_t i = 0; i < arr.size(); ++i) {
                if (found) return;
                json& it = arr[i];
                if (!it.is_object()) continue;
                path.push_back(static_cast<int>(i));
                if (it.value("uuid", std::string{}) == stopped_uuid) {
                    found = &it; stopped_path = path; path.pop_back(); return;
                }
                if (it.value("type", std::string{}) == "group" &&
                    it.contains("children")) walk(it["children"], path);
                path.pop_back();
            }
        };
        if (document_.contains("items")) {
            std::vector<int> p;
            walk(document_["items"], p);
        }
        if (!found) return;
        // A QuickPlay is an anytime trigger. Stopping or finishing it must not
        // advance, replace, or otherwise disturb the Program Up Next pointer.
        if (is_quick_play_cue(*found)) return;
        // The natural end of a cue with an ending is advanced by the sequencer
        // itself. A manual stop takes the cue out of the sequencer, so it arms
        // what GO would start: a Go To ending's target, a Loop's continuation,
        // otherwise the next cue in order.
        std::string action = "nothing";
        if (found->contains("endBehavior") && (*found)["endBehavior"].is_object())
            action = json_get_or((*found)["endBehavior"], "action",
                                 std::string{"nothing"});
        if (action == "nothing" && !cue_next_without_ending) return;
        if (action != "nothing" && !was_manual) return;
        if (action == "goto-item" || action == "goto-index")
            next_to_arm = resolve_next_item_locked(stopped_uuid, /*manual_go=*/false);
        else if (action == "loop")
            next_to_arm = resolve_loop_continuation_target_locked(stopped_uuid);

        // Advance to the next item in document order. A cue that is the last
        // in its group goes on to the item after the group (and so on up),
        // not to the top of the show; children of a Play All group started
        // together, so the last of them to finish goes after the group too.
        const auto node_at = [&](const std::vector<int>& path) -> const json* {
            if (path.empty() || !document_.contains("items")) return nullptr;
            const json* node = &document_["items"];
            const json* found_node = nullptr;
            for (const int index : path) {
                if (!node->is_array() || index < 0 || static_cast<std::size_t>(index) >= node->size()) return nullptr;
                found_node = &(*node)[static_cast<std::size_t>(index)];
                node = found_node->contains("children") ? &(*found_node)["children"] : found_node;
            }
            return found_node;
        };
        std::vector<int> next_path = stopped_path;
        while (next_to_arm.empty() && !next_path.empty()) {
            std::vector<int> parent_path(next_path.begin(), next_path.end() - 1);
            const json* parent = node_at(parent_path);
            const bool play_all = parent && parent->contains("startBehavior") && (*parent)["startBehavior"].is_object() &&
                json_get_or((*parent)["startBehavior"], "action", std::string{}) == "play-all";
            if (!play_all) {
                next_path.back()++;
                const std::string nxt = resolve_index_path_locked(next_path);
                if (!nxt.empty()) { next_to_arm = nxt; break; }
            }
            next_path = parent_path;
        }
        if (next_to_arm.empty() && !was_manual) {
            // Fell off the end of the show on a natural end → wrap to the first
            // playable item so a single GO restarts the show. A manual stop
            // leaves the arming empty (operator is holding the show).
            next_to_arm = first_playable_item_uuid_locked();
        }
    }

    if (!next_to_arm.empty()) (void)set_next_item_override(next_to_arm, /*manual=*/false);
}

void ProjectState::announce_cleared_next_item() {
    std::function<void(const std::string&)> cb;
    {
        std::lock_guard lock{mutex_};
        if (!next_item_override_.empty()) return;
        cb = next_item_broadcaster_;
    }
    if (cb) cb("");
}

void ProjectState::arm_first_item_on_open() {
    std::string first;
    {
        std::lock_guard lock{mutex_};
        if (document_.contains("settings") && document_["settings"].is_object()) {
            const auto& s = document_["settings"];
            if (s.contains("autoCueNextWithoutEndBehavior") &&
                s["autoCueNextWithoutEndBehavior"].is_boolean() &&
                !s["autoCueNextWithoutEndBehavior"].get<bool>()) return;
        }
        if (!next_item_override_.empty()) return;  // already armed
        // Don't clobber a rejoined running session.
        for (auto& [_, c] : cues_) {
            if (auto pi = engine_.find_cue(c.id)) {
                const auto ts = pi->stats().transport;
                if (ts != audio::TransportState::Stopped) return;
            }
        }
        first = first_playable_item_uuid_locked();
    }
    if (!first.empty()) (void)set_next_item_override(first, /*manual=*/false);
}

void ProjectState::handle_item_ended(std::unique_lock<std::recursive_mutex>& lifecycle_lock, const SequencedItem& item) {
    const auto intent = playback_intent_revision_;
    const auto generation = document_generation_;
    const auto current = [&] {
        return intent == playback_intent_revision_ && generation == document_generation_;
    };
    // Ensure the engine explicitly transitions the transport state and 
    // triggers a cue_state broadcast so the client UI updates.
    engine_.stop(item.cue_id);

    release_duck_owners(item);

    if (handle_linked_media_finished(lifecycle_lock, item.uuid)) return;

    // The Start Next marker already advanced the playlist while this cue was
    // still playing — firing the end behaviour now would trigger the next
    // item a second time.
    if (item.start_next_triggered) {
        Logger::playback("END BEHAVIOUR suppressed for '{}' "
                         "(Start Next marker already fired)", item.uuid);
        complete_group_runs_for_item(lifecycle_lock, item.uuid);
        return;
    }

    // The operator switched Cue to Continue off for this pass: it ends the
    // way a QuickPlay with no ending does, and Up Next is left alone.
    if (item.follow_suppressed) {
        Logger::playback("END BEHAVIOUR cancelled for '{}' (Cue to Continue off)", item.uuid);
        arm_next_after_stop(item.uuid, /*was_manual=*/false);
        if (current()) complete_group_runs_for_item(lifecycle_lock, item.uuid);
        return;
    }

    const auto trigger_follow = [&](const std::string& target, bool allow_music_backup, bool buffered) {
        const auto target_is_current = [&] {
            if (item.continue_armed) {
                if (item.continue_to_play_next) return target == play_next_playlist_target(item.uuid);
                std::lock_guard lock{mutex_};
                return target == (next_item_override_manual_ && !next_item_for_go_only_
                    ? next_item_override_ : item.continue_target_uuid);
            }
            return target == resolve_advance_target(item.uuid, buffered);
        };
        if (!target.empty() && (item_on_air(target) ||
            trigger_sequence_item(lifecycle_lock, item.uuid, target, -1.0, {}, false, buffered))) return;
        if (!current() || !target_is_current()) return;
        if (buffered) {
            if (target.empty()) {
                std::lock_guard lock{sequencer_mutex_};
                if (std::any_of(group_runs_.begin(), group_runs_.end(), [&](const GroupRun& group) {
                    return (group.end_action == "next" || group.end_action == "goto-item" ||
                            group.end_action == "goto-index") &&
                        std::find(group.descendants.begin(), group.descendants.end(), item.uuid) != group.descendants.end();
                })) return;
            }
            if (start_music_backup(lifecycle_lock, item.uuid, target)) return;
        }
        if (!current() || (target.empty() && allow_music_backup && !buffered)) return;
        cancel_group_runs_for_item(item.uuid);
        // Do not retry automatically after EOF: a repaired cue could otherwise
        // fire long after its scheduled time. Keep a valid target for explicit GO.
        if (!target.empty() && next_item_override().empty())
            (void)set_next_item_override(target, /*manual=*/false);
        Logger::warn("Follow target '{}' for '{}' did not start; use GO after correcting the target",
                     target, item.uuid);
        std::function<void(const json&)> cb;
        { std::lock_guard lock{mutex_}; cb = ui_state_broadcaster_; }
        if (cb) cb(json{{"type", "playback_error"}, {"code", buffered ? "sequence_ended" : "sequence_target_invalid"},
                        {"message", buffered ? "Backup music unavailable. Check Up Next and press GO."
                            : "Follow target unavailable. Correct its media/output selection, then press GO."},
                        {"item_uuid", item.uuid}, {"target_uuid", target}});
    };

    if (item.continue_armed) {
        auto target = item.continue_target_uuid;
        if (item.continue_to_play_next) {
            target = play_next_playlist_target(item.uuid);
        } else {
            std::lock_guard lock{mutex_};
            if (next_item_override_manual_ && !next_item_for_go_only_) target = next_item_override_;
        }
        Logger::playback("CUE TO CONTINUE END: item '{}' target='{}'",
                         item.uuid, target);
        if (!target.empty()) trigger_follow(target, false, false);
        if (current()) complete_group_runs_for_item(lifecycle_lock, item.uuid);
        return;
    }

    // Read end-behaviour from the document.
    std::string end_action;
    {
        std::lock_guard lock{mutex_};
        for_each_item(document_, [&](json& current, const std::string&) {
            if (current.value("uuid", std::string{}) == item.uuid &&
                current.contains("endBehavior") && current["endBehavior"].is_object())
                end_action = current["endBehavior"].value("action", std::string{});
        });
    }

    Logger::playback("END BEHAVIOUR: item '{}' action='{}'", item.uuid, end_action);

    if (end_action == "loop") {
        // Normally a looping cue never reaches here (the audio thread seeks
        // back to the in-point on EOF). This is the fallback path for when the
        // engine couldn't loop (e.g. a decoder that can't seek) — re-trigger
        // the same item so "loop" still loops, just with a gap.
        (void)play_item_impl(lifecycle_lock, item.uuid, -1.0, audio::CueId{}, -1.0, ItemPlayPhase::Immediate);
    } else if (end_action == "next" || end_action == "goto-item" ||
               end_action == "goto-index") {
        const bool buffered = end_action == "next" && !music_backup_for(item.uuid).empty();
        const auto target = resolve_advance_target(item.uuid, buffered);
        trigger_follow(target, end_action == "next", buffered);
    } else {
        // A playlist card is a real cue. When the cue that comes next (the
        // armed Play Next, else the next item in order) is a card with
        // Auto-start on (the default), the natural end of this cue starts it
        // and hands Video Output to it. Auto-start off leaves it armed for GO.
        std::string armed_card;
        {
            std::lock_guard lock{mutex_};
            std::string candidate_uuid;
            if (!next_item_override_.empty()) {
                if (!next_item_for_go_only_) candidate_uuid = next_item_override_;
            } else {
                candidate_uuid = resolve_next_item_locked(item.uuid, /*manual_go=*/true);
            }
            if (!candidate_uuid.empty()) {
                for_each_item(document_, [&](json& candidate, const std::string&) {
                    if (candidate.value("uuid", std::string{}) == candidate_uuid &&
                        candidate.value("type", std::string{}) == "card" &&
                        !(candidate.contains("autoStart") && candidate["autoStart"].is_boolean() &&
                          !candidate["autoStart"].get<bool>()))
                        armed_card = candidate_uuid;
                });
            }
        }
        if (!armed_card.empty()) {
            trigger_follow(armed_card, false, false);
        } else {
            // "nothing" (or unrecognized) end behaviour: no automatic media
            // advance, but keep a valid target armed for explicit GO.
            arm_next_after_stop(item.uuid, /*was_manual=*/false);
        }
    }
    if (current()) complete_group_runs_for_item(lifecycle_lock, item.uuid);
}

} // namespace liveplay::core
