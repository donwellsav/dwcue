// Device-free native regressions. Never call AudioEngine::start(), load a
// ProjectState document (which prepares routing), or run the native server.
#include "liveplay/audio/playback_item.hpp"
#include "liveplay/core/project_state.hpp"
#include "liveplay/net/project_archive.hpp"
#include "liveplay/logger.hpp"
#include <array>
#include <chrono>
#include <cmath>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <limits>
#include <memory>
#include <stdexcept>
#include <string>
#if defined(_WIN32)
#  ifndef NOMINMAX
#    define NOMINMAX
#  endif
#  include <windows.h>
#endif

namespace fs = std::filesystem;
namespace au = liveplay::audio;
namespace pa = liveplay::net::project_archive;
using liveplay::core::ProjectState;
using json = nlohmann::json;
using TS = au::TransportState;

static void need(bool ok, const char* message) {
    if (!ok) throw std::runtime_error(message);
}

namespace liveplay::audio {
// No layout tricks or private/public preprocessor substitution. Used only
// before rendering; no live decoder/transport state is concurrently changed.
struct PlaybackItemRegressionAccess {
    static void bounds(PlaybackItem& p, std::uint64_t total, std::uint64_t out) {
        p.duration_frames_.store(total);
        p.out_point_frames_.store(out);
    }
    static void fail_next(PlaybackItem& p) {
        const auto r = p.read_ahead_read_.load();
        if (p.read_ahead_.empty() || r >= p.read_ahead_write_.load())
            throw std::runtime_error("error injection needs queued PCM");
        p.read_ahead_[r % p.read_ahead_.size()].decoder_result = MA_IO_ERROR;
    }
};
}
using Access = au::PlaybackItemRegressionAccess;

struct Sandbox {
    fs::path root;
    Sandbox() {
        fs::create_directories(".scratch");
        const auto stamp = std::chrono::steady_clock::now().time_since_epoch().count();
        root = fs::absolute(fs::path(".scratch") / ("native-regression-" + std::to_string(stamp)));
        need(fs::create_directory(root), "reserve fresh sandbox");
    }
    ~Sandbox() { std::error_code ec; fs::remove_all(root, ec); }
};

static void put(const fs::path& path, const json& value) {
    std::ofstream out(path, std::ios::binary);
    out << value.dump(2);
    out.close();
    need(bool(out), "write JSON fixture");
}

static void wav(const fs::path& path, std::uint32_t frames) {
    std::ofstream out(path, std::ios::binary);
    auto le = [&](std::uint32_t v, unsigned bytes) {
        for (unsigned i = 0; i < bytes; ++i)
            out.put(static_cast<char>((v >> (8 * i)) & 255));
    };
    out.write("RIFF", 4); le(36 + frames * 2, 4);
    out.write("WAVEfmt ", 8); le(16, 4); le(1, 2); le(1, 2);
    le(48000, 4); le(96000, 4); le(2, 2); le(16, 2);
    out.write("data", 4); le(frames * 2, 4);
    for (std::uint32_t i = 0; i < frames; ++i) le(16384, 2);
    out.close();
    need(bool(out), "write mono PCM16 fixture");
}

static std::unique_ptr<au::PlaybackItem> loaded(const fs::path& path) {
    au::PlaybackItemDesc d;
    d.id = au::CueId{"regression"};
    d.file_path = path;
    d.mix_sample_rate = 48000;
    d.render_block = 256;
    d.fade_out_duration = std::chrono::milliseconds{1000};
    auto p = std::make_unique<au::PlaybackItem>(d);
    need(p->load(), "load PCM fixture");
    need(p->source_channel_count() == 1, "fixture must decode mono");
    return p;
}

static void start(au::PlaybackItem& p) {
    need(p.prime(), "prime real decoder");
    p.play();
    need(p.stats().transport == TS::Playing, "play fixture");
}

struct Pump {
    std::array<float, 256> pcm{};
    std::size_t step(au::PlaybackItem& p, bool refill = true) {
        if (refill) p.service_read_ahead(48);
        float* channels[] = {pcm.data()};
        return p.render_block(channels, 1, pcm.size());
    }
    void drain(au::PlaybackItem& p, unsigned limit = 800) {
        for (unsigned i = 0; i < limit && p.stats().transport != TS::Stopped; ++i) step(p);
        need(p.stats().transport == TS::Stopped, "bounded completion");
    }
};

static void natural_eof(const fs::path& short_file, std::uint64_t out) {
    auto p = loaded(short_file);
    need(p->duration_frames() == 48000, "known fixture length");
    Access::bounds(*p, 48000, out);
    start(*p);
    Pump pump;
    std::uint64_t written = 0;
    for (unsigned i = 0; i < 189 && p->stats().transport != TS::Stopped; ++i) {
        const auto n = pump.step(*p);
        written += n;
        for (std::size_t j = 0; j < n; ++j)
            need(std::abs(pump.pcm[j] - 0.5f) < 0.00001f, "natural EOF must not fade/cut real PCM");
        for (std::size_t j = n; j < pump.pcm.size(); ++j)
            need(pump.pcm[j] == 0, "partial block padding");
    }
    need(written == 48000, "render every source frame exactly once");
    need(p->stats().transport == TS::Stopped, "EOF must not wait through a one-second silent fade");
    need(!p->had_decode_error(), "clean EOF is not an error");
    need(p->take_natural_end(), "EOF publishes natural completion");
    need(!p->take_natural_end(), "natural completion is one-shot");
}

static void trim_loop_stop_error(const fs::path& short_file, const fs::path& long_file) {
    Pump pump;
    auto trim = loaded(long_file);
    trim->set_out_point_seconds(0.5);
    start(*trim);
    for (unsigned i = 0; i < 100 && trim->stats().transport == TS::Playing; ++i) pump.step(*trim);
    need(trim->stats().transport == TS::FadingOut, "early trim starts fade");
    need(!trim->take_natural_end(), "trim must finish fade before follow");
    need(pump.step(*trim) == 256, "trim fades actual tail audio");
    need(pump.pcm.front() > pump.pcm.back() && pump.pcm.back() > 0, "decreasing, nonzero tail envelope");
    pump.drain(*trim);
    need(trim->stats().playhead_frame >= 72000 && trim->stats().playhead_frame <= 72256, "one-second trim tail");
    need(trim->take_natural_end() && !trim->take_natural_end(), "trim follows once, after fade");

    auto manual = loaded(long_file);
    start(*manual); pump.step(*manual); manual->stop(); pump.drain(*manual);
    need(!manual->take_natural_end(), "explicit fade-stop must not follow");
    auto hard = loaded(long_file);
    start(*hard); hard->stop_now();
    need(!hard->take_natural_end(), "hard stop must not follow");

    auto loop = loaded(short_file);
    loop->set_loop(true); start(*loop);
    for (unsigned i = 0; i < 600; ++i) {
        need(pump.step(*loop) == 256, "loop supplies continuous PCM");
        need(loop->stats().transport == TS::Playing && !loop->take_natural_end(), "loop must not publish completion");
    }
    loop->stop_now();
    auto starved = loaded(long_file);
    start(*starved);
    for (unsigned i = 0; i < 100 && starved->stats().transport != TS::Stopped; ++i) pump.step(*starved, false);
    need(starved->stats().transport == TS::Stopped && starved->had_decode_error(), "starvation becomes terminal error");
    need(starved->take_decode_error() == MA_TIMEOUT && starved->take_decode_error() == 0 && !starved->take_natural_end(), "timeout never becomes natural follow");
    auto broken = loaded(long_file);
    start(*broken); Access::fail_next(*broken);
    need(pump.step(*broken, false) == 0, "queued decoder error stops render");
    for (float sample : pump.pcm) need(sample == 0, "error block is silent");
    need(broken->stats().transport == TS::Stopped && broken->had_decode_error() && broken->take_decode_error() == MA_IO_ERROR && broken->take_decode_error() == 0 && !broken->take_natural_end(), "decoder error never follows");
}

static void integer_bounds() {
    au::PlaybackItemDesc d;
    au::PlaybackItem p(d);
    for (const std::uint64_t out : std::array<std::uint64_t, 6>{0, 47744, 47999, 48000, 48256, std::numeric_limits<std::uint64_t>::max() - 127}) {
        Access::bounds(p, 48000, out);
        need(p.end_frame() == 48000, "known-length natural boundary");
    }
    Access::bounds(p, 48000, 47743);
    need(p.end_frame() == 47743, "257 frames remaining is a soft trim");
    for (const std::uint64_t out : std::array<std::uint64_t, 3>{1, 256, std::numeric_limits<std::uint64_t>::max() - 127}) {
        Access::bounds(p, 0, out);
        need(p.end_frame() == out, "unknown length preserves positive trim");
    }
}

static void cards(bool fallback) {
    for (int count = fallback ? 1 : 4; count <= 4; ++count) {
        au::AudioEngine engine; // Deliberately never start or prepare output.
        ProjectState state(engine);
        for (int i = 0; i < count; ++i)
            (void)state.add_item(json{{"uuid", "c" + std::to_string(i)}, {"type", "card"}, {"index", json::array({i})}, {"displayName", "Generated card"}, {"card", json::object()}, {"endBehavior", json{{"action", "nothing"}}}});
        need(state.set_next_item_override(""), "clear arming");
        auto expect_go = [&](const char* uuid, const char* source = "") {
            const auto next = state.state_summary().at("next");
            need(next.is_object() && next.value("itemUuid", "") == uuid, "Up Next target");
            if (*source) need(next.value("source", "") == source, "next source");
            need(state.go() == uuid && state.active_card_uuid() == uuid, "GO fires exactly the displayed card");
        };
        if (fallback) {
            expect_go("c0");
        } else {
            need(state.play_item("c1"), "put non-first card on air");
            need(state.set_next_item_override(""), "remove automatic arming");
            expect_go("c2", "auto");
            need(state.set_next_item_override("c0"), "explicit operator choice");
            expect_go("c0", "override");
            need(state.next_item_override() != "c0", "spent override consumed");
            need(state.play_item("c3"), "put last card on air");
            need(state.set_next_item_override(""), "clear arming at last card");
            need(state.state_summary().at("next").is_null() && state.go().empty(), "active last card must not idle-wrap");
        }
        need(!engine.is_running(), "engine remained stopped");
    }
}

static void manual_card_arming() {
    au::AudioEngine engine;
    ProjectState state(engine);
    for (int i = 0; i < 3; ++i)
        (void)state.add_item(json{{"uuid", "m" + std::to_string(i)}, {"type", "card"}, {"index", json::array({i})}, {"card", json::object()}});
    need(state.set_next_item_override("m2"), "operator arms later card");
    (void)state.set_next_item_override("m2", false); // Must not demote manual to auto.
    (void)state.set_next_item_override("m1", false);
    (void)state.set_next_item_override("", false);
    need(state.next_item_override() == "m2", "automatic updates cannot demote, replace, or clear manual arming");
    need(state.play_item("m0"), "operator fires different card");
    const auto next = state.state_summary().at("next");
    need(next.is_object() && next.value("itemUuid", "") == "m2" && next.value("source", "") == "override", "card's automatic successor cannot replace operator arming");
    need(state.go() == "m2" && state.active_card_uuid() == "m2", "GO honors preserved operator arming");
    need(state.next_item_override() != "m2", "GO consumes preserved arming");
    need(state.set_next_item_override("m1") && state.trigger_item("m1"), "successful trigger consumes armed card");
    need(state.active_card_uuid() == "m1" && state.next_item_override() != "m1", "consumption is not blocked as automatic arming");
    need(!engine.is_running(), "no device initialized");
}

static void archives(const fs::path& root, const fs::path& linked) {
    const auto folder = root / "show";
    fs::create_directory(folder);
    const auto show = folder / "show.dwcue", zip = root / "show.dwcuepack";
    const auto missing = root / "missing.wav";
    json doc{{"name", "Archive fixture"}, {"items", json::array({json{{"uuid", "a"}, {"type", "audio"}, {"mediaServerPath", linked.string()}}, json{{"uuid", "b"}, {"type", "audio"}, {"mediaServerPath", missing.string()}}})}};
    put(show, doc); put(folder / "other.dwcue", doc);
    auto result = pa::export_project(folder, show, zip);
    need(result.ok && result.status == 200, "export with missing linked media");
    const auto imported = pa::import_project(zip, zip.filename(), root / "unpacked");
    need(imported.ok, "export is a valid single-root native archive");
    json packed; std::ifstream input(imported.project_file); input >> packed;
    need(packed["items"][0].value("mediaPath", "") == "media/one.wav" && !packed["items"][0].contains("mediaServerPath") && fs::exists(root / "unpacked/media/one.wav"), "linked media packed");
    need(packed["items"][1].value("mediaServerPath", "") == missing.string(), "missing linked reference remains intact");
    const auto absent = root / "absent.dwcuepack";
    result = pa::export_project(folder, folder / "missing.dwcue", absent);
    need(!result.ok && result.status == 400 && !fs::exists(absent), "missing active project creates no output");
    const auto no_parent = root / "absent-parent/out.dwcuepack";
    result = pa::export_project(folder, show, no_parent);
    need(!result.ok && result.status == 500 && !fs::exists(no_parent), "output initialization failure leaves no archive");
    doc["items"][0]["mediaPath"] = 42;
    put(show, doc);
    const auto failed_zip = root / "failed.dwcuepack";
    bool failed = false;
    try { failed = !pa::export_project(folder, show, failed_zip).ok; }
    catch (const std::exception&) { failed = true; }
    need(failed && !fs::exists(failed_zip), "post-init error removes partial ZIP");
}

static void archive_entry_failure(const fs::path& root) {
    const auto folder = root / "unreadable-show";
    fs::create_directory(folder);
    const auto show = folder / "show.dwcue", locked = folder / "locked.wav";
    const auto output = root / "unreadable.dwcuepack";
    put(show, json{{"items", json::array()}});
    wav(locked, 48000);
#if defined(_WIN32)
    HANDLE handle = CreateFileW(locked.c_str(), GENERIC_READ, 0, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    need(handle != INVALID_HANDLE_VALUE, "lock generated fixture");
#else
    fs::permissions(locked, fs::perms::none);
    if (std::ifstream probe(locked); probe) {
        fs::permissions(locked, fs::perms::owner_all);
        std::cout << "SKIP Unix unreadable-file scenario: caller bypasses mode bits\n";
        return;
    }
#endif
    const auto result = pa::export_project(folder, show, output);
#if defined(_WIN32)
    CloseHandle(handle);
#else
    fs::permissions(locked, fs::perms::owner_all);
#endif
    need(!result.ok && result.status == 500 && !fs::exists(output), "unreadable input fails with no partial ZIP");
    need(result.error.find("locked.wav") != std::string::npos, "error names failed entry, not just archive");
    need(result.error.find("written") != std::string::npos, "error acknowledges output failure is also possible");
}

static void replace_media(const fs::path& root) {
    const auto original = root / "replace.wav", replacement = root / "replacement.wav";
    wav(original, 48000); wav(replacement, 96000);
    auto p = loaded(original); // Retains its decoder/file handle.
    const auto old_revision = p->source_revision();
    need(!old_revision.empty(), "record loaded media revision");
#if defined(_WIN32)
    need(MoveFileExW(replacement.c_str(), original.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH), "replace media with decoder held open");
#else
    fs::rename(replacement, original);
#endif
    // refresh_source_revision reports a comparison; it does not latch the
    // decoder worker's source_changed flag. Assert the public comparison.
    need(p->refresh_source_revision(), "detect new media revision");
    need(p->load() && p->duration_frames() == 96000 &&
        p->source_revision() != old_revision && !p->refresh_source_revision(), "reload replacement duration and revision");
    start(*p);
    Pump pump;
    need(pump.step(*p) == 256 && std::abs(pump.pcm[0] - 0.5f) < 0.00001f, "decode replacement audio");
    p->seek_seconds(0.5);
    need(p->prime() && pump.step(*p) == 256, "seek replacement after reload");
    p->stop_now();
}

int main(int argc, char** argv) {
    liveplay::Logger::set_min_level(liveplay::LogLevel::Error);
    Sandbox sandbox;
    const auto one = sandbox.root / "one.wav", three = sandbox.root / "three.wav";
    wav(one, 48000); wav(three, 144000);
    unsigned failures = 0, tests = 0;
    const std::string only = argc == 2 ? argv[1] : "";
    auto run = [&](const std::string& name, auto test) {
        if (!only.empty() && only != name) return;
        ++tests;
        try { test(); std::cout << "PASS " << name << '\n'; }
        catch (const std::exception& e) { ++failures; std::cerr << "FAIL " << name << ": " << e.what() << '\n'; }
    };
    for (const std::uint64_t out : std::array<std::uint64_t, 6>{0, 47744, 47999, 48000, 48256, std::numeric_limits<std::uint64_t>::max() - 127})
        run("real natural EOF out=" + std::to_string(out), [&] { natural_eof(one, out); });
    run("trim/loop/stop/error", [&] { trim_loop_stop_error(one, three); });
    run("integer EOF classification", integer_bounds);
    run("generated card fallback", [&] { cards(true); });
    run("card precedence", [&] { cards(false); });
    run("manual card arming", manual_card_arming);
    run("archive fixtures", [&] { archives(sandbox.root, one); });
    run("archive entry failure", [&] { archive_entry_failure(sandbox.root); });
    run("replace media while decoder open", [&] { replace_media(sandbox.root); });
    std::cout << "RESULT " << tests - failures << '/' << tests << " groups passed\n";
    return failures || tests == 0 ? 1 : 0;
}
