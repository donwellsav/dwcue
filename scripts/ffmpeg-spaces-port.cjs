// Generate a candidate-local overlay of the pinned upstream port. Keep its
// features, source digest, patches and license; only adapt whitespace paths.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function prepareFFmpegOverlay(root, vcpkg) {
  const source = path.join(vcpkg, 'ports/ffmpeg');
  let port = fs.readFileSync(path.join(source, 'portfile.cmake'), 'utf8');
  if (crypto.createHash('sha256').update(port).digest('hex') !==
      'e1a6b1130b68bfad3712fee3878d564796abf5e89d915474416c83adbfab3801') {
    throw new Error('Pinned FFmpeg port changed; review the whitespace-path adaptation.');
  }
  const replace = (before, after, count = 1) => {
    if (port.split(before).length - 1 !== count) throw new Error('Unexpected FFmpeg port structure.');
    port = port.split(before).join(after);
  };
  replace('if(SOURCE_PATH MATCHES " ")\n    message(FATAL_ERROR "Error: ffmpeg will not build with spaces in the path. Please use a directory with no spaces")\nendif()',
    `if(SOURCE_PATH MATCHES " ")
    if(NOT VCPKG_TARGET_IS_OSX OR NOT VCPKG_OSX_ARCHITECTURES MATCHES "^(arm64|x86_64)$")
        message(FATAL_ERROR "Whitespace adaptation supports one macOS architecture only")
    endif()
    set(DWCUE_FFMPEG_RELATIVE_PATHS ON)
endif()`);
  const configure = 'configure_file("${CMAKE_CURRENT_LIST_DIR}/build.sh.in" "${BUILD_DIR}/build.sh" @ONLY)';
  replace(configure, `if(DWCUE_FFMPEG_RELATIVE_PATHS)
        file(RELATIVE_PATH DWCUE_FFMPEG_INSTALL_PREFIX "\${BUILD_DIR}" "\${INST_PREFIX}")
        file(RELATIVE_PATH DWCUE_FFMPEG_DEPENDENCY_PREFIX "\${BUILD_DIR}" "\${CURRENT_INSTALLED_DIR}")
        configure_file("\${CMAKE_CURRENT_LIST_DIR}/build-spaces.sh.in" "\${BUILD_DIR}/build.sh" @ONLY)
    else()
        ${configure}
    endif()`, 2);
  replace('vcpkg_fixup_pkgconfig()', `# Relative installation prefixes keep make free of whitespace; normalize the
# metadata before the upstream relocatability fix-up.
if(DWCUE_FFMPEG_RELATIVE_PATHS)
    foreach(kind rel dbg)
        set(package_prefix "\${CURRENT_PACKAGES_DIR}")
        if(kind STREQUAL "dbg")
            string(APPEND package_prefix "/debug")
        endif()
        file(RELATIVE_PATH relative_prefix "\${CURRENT_BUILDTREES_DIR}/\${TARGET_TRIPLET}-\${kind}" "\${package_prefix}")
        file(GLOB pc_files "\${package_prefix}/lib/pkgconfig/*.pc")
        foreach(pc IN LISTS pc_files)
            file(READ "\${pc}" text)
            string(REPLACE "prefix=\${relative_prefix}" "prefix=\${package_prefix}" text "\${text}")
            file(WRITE "\${pc}" "\${text}")
        endforeach()
    endforeach()
endif()
vcpkg_fixup_pkgconfig()`);
  const overlays = path.join(root, '.scratch/vcpkg-overlay');
  const target = path.join(overlays, 'ffmpeg');
  fs.mkdirSync(overlays, { recursive: true });
  fs.cpSync(source, target, { recursive: true });
  fs.copyFileSync(path.join(vcpkg, 'LICENSE.txt'), path.join(target, 'VCPKG-LICENSE.txt'));
  fs.writeFileSync(path.join(target, 'portfile.cmake'), port);
  fs.copyFileSync(path.join(__dirname, 'ffmpeg-spaces-build.sh.in'), path.join(target, 'build-spaces.sh.in'));
  return overlays;
}

module.exports = { prepareFFmpegOverlay };
