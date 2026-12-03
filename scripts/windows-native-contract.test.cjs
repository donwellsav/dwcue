'use strict';

// Cross-host source/ownership contracts, NOT native Windows audio/Win32 tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const root = path.resolve(__dirname, '..');
// Source contracts must mean the same thing in LF and CRLF checkouts.
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

test('MMCSS registration owns/reverts its handle on the worker, including failure and unwinding', t => {
  const source = read('server/src/audio/engine.cpp');
  const start = source.indexOf('class RenderThreadMmcss {');
  assert.notEqual(start, -1, 'render-thread MMCSS owner is missing');
  const end = source.indexOf('\n};', start);
  assert.ok(end > start);
  const owner = source.slice(start, end + 3);
  const loop = source.slice(source.indexOf('void AudioEngine::render_loop() {'));
  assert.match(loop, /^void AudioEngine::render_loop\(\) \{\s*#if defined\(_WIN32\)\s*RenderThreadMmcss \w+;/);
  fs.mkdirSync(path.join(root, '.scratch'), { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, '.scratch/mmcss-contract-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'contract.cpp'), `
#include <cassert>
#include <cwchar>
#include <initializer_list>
#include <stdexcept>
#include <thread>
#include <type_traits>
#ifdef NDEBUG
#error MMCSS contract requires active assertions in Release.
#endif
using DWORD = unsigned long;
using HANDLE = void*;
static bool fail = false;
static unsigned sets = 0, reverts = 0, warnings = 0;
static std::thread::id registered;
struct Logger { template<class... Args> static void warn(Args&&...) { ++warnings; } };
DWORD GetLastError() { return 123; }
HANDLE AvSetMmThreadCharacteristicsW(const wchar_t* name, DWORD* index) {
    assert(std::wcscmp(name, L"Pro Audio") == 0 && *index == 0);
    registered = std::this_thread::get_id(); ++sets;
    return fail ? nullptr : reinterpret_cast<HANDLE>(1);
}
bool AvRevertMmThreadCharacteristics(HANDLE handle) {
    assert(handle == reinterpret_cast<HANDLE>(1));
    assert(std::this_thread::get_id() == registered); ++reverts; return true;
}
${owner}
static_assert(!std::is_copy_constructible_v<RenderThreadMmcss>);
static_assert(!std::is_move_constructible_v<RenderThreadMmcss>);
int main() {
    for (bool refused : {false, true}) for (bool unwind : {false, true}) {
        fail = refused; sets = reverts = warnings = 0;
        std::thread worker([&] { try { RenderThreadMmcss registration; if (unwind) throw std::runtime_error("stop"); } catch (const std::runtime_error&) {} });
        worker.join();
        assert(sets == 1 && reverts == (refused ? 0u : 1u));
        assert(warnings == (refused ? 1u : 0u));
    }
}
`);
  fs.writeFileSync(path.join(dir, 'CMakeLists.txt'), `
cmake_minimum_required(VERSION 3.21)
project(dwcue_mmcss_contract LANGUAGES CXX)
find_package(Threads REQUIRED)
add_executable(mmcss-contract contract.cpp)
target_compile_features(mmcss-contract PRIVATE cxx_std_20)
target_link_libraries(mmcss-contract PRIVATE Threads::Threads)
if(MSVC)
    target_compile_options(mmcss-contract PRIVATE /UNDEBUG)
else()
    target_compile_options(mmcss-contract PRIVATE -UNDEBUG)
endif()
enable_testing()
add_test(NAME mmcss-contract COMMAND mmcss-contract)
set_tests_properties(mmcss-contract PROPERTIES TIMEOUT 10)
`);
  const build = path.join(dir, 'build');
  // CMake chooses the host compiler; CTest resolves .exe/Release directories.
  // No shell, GNU-only flags, or guessed executable paths (including MSVC).
  for (const [command, args] of [
    ['cmake', ['-S', dir, '-B', build, '-DCMAKE_BUILD_TYPE=Release']],
    ['cmake', ['--build', build, '--target', 'mmcss-contract', '--config', 'Release']],
    ['ctest', ['--test-dir', build, '--build-config', 'Release', '--no-tests=error', '--output-on-failure']],
  ]) {
    const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', shell: false, windowsHide: true, timeout: 60000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, `${command}: ${result.signal || ''}\n${result.stdout}\n${result.stderr}`);
  }
});

test('MMCSS is linked and both first-open and reopen callbacks request Pro Audio', () => {
  assert.match(read('server/CMakeLists.txt'), /elseif\(WIN32\)[\s\S]*?target_link_libraries\(liveplay_miniaudio PUBLIC ole32 winmm avrt\)/);
  const source = read('server/src/audio/engine.cpp');
  assert.equal((source.match(/cfg\.wasapi\.usage\s*=\s*ma_wasapi_usage_pro_audio/g) || []).length, 2);
});

test('startup waits for a fresh bounded scan and does not claim a timed-out empty result proves no devices', () => {
  const source = read('server/src/main.cpp');
  assert.match(source, /auto devices = engine->enumerate_devices_fresh\(std::chrono::milliseconds\{2000\}\)/);
  assert.match(source, /scan may still be initializing or unavailable/);
});

test('Windows FFmpeg media opens include delete sharing and all open/close sites use the paired owner', () => {
  const source = read('server/src/audio/decoder.cpp');
  assert.match(source, /FILE_SHARE_READ\s*\|\s*FILE_SHARE_WRITE\s*\|\s*FILE_SHARE_DELETE/);
  assert.match(source, /AVFMT_FLAG_CUSTOM_IO/);
  assert.match(source, /av_freep\(&pb->buffer\);\s*avio_context_free\(&pb\)/);
  assert.match(source, /CloseHandle\(io->handle\)/);
  assert.match(source, /GetFileSizeEx/);
  assert.match(source, /SetFilePointerEx/);
  assert.match(source, /got == 0 \? AVERROR_EOF/);
  assert.equal((source.match(/avformat_open_input\(/g) || []).length, 2, 'only the Win32 owner and non-Windows fallback may open directly');
  assert.equal((source.match(/avformat_close_input\(/g) || []).length, 2, 'all close paths must pass through paired custom-I/O cleanup');
  for (const call of ['open_media_input(&fresh', 'open_media_input(&source->format', 'open_media_input(&format']) assert.ok(source.includes(call), call);
});
