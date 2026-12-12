#!/usr/bin/env bash
# Build a small replacement for the Electron 45 audio decoding probe.
set -euo pipefail

if [[ $# != 2 ]]; then
  echo "Usage: bash rebuild-ffmpeg.sh FFMPEG_SOURCE NEW_BUILD_DIRECTORY" >&2
  exit 2
fi
source_dir=$(cd "$1" && pwd)
mkdir "$2"
cd "$2"

case "$(uname -s)/$(uname -m)" in
  Darwin/arm64)
    configure_args=(--cc=clang)
    ;;
  MINGW*/x86_64 | MSYS*/x86_64)
    configure_args=(--cc=gcc --target-os=mingw32 --disable-x86asm)
    ;;
  *) echo "This example supports macOS arm64 and MSYS2 MinGW x64." >&2; exit 2 ;;
esac

"$source_dir/configure" "${configure_args[@]}" --disable-everything --disable-autodetect \
  --disable-programs --disable-doc --disable-network --disable-avdevice --disable-avfilter \
  --disable-swresample --disable-swscale --disable-debug --enable-pic \
  --enable-decoder=aac,h264,pcm_s16le --enable-parser=aac,h264 \
  --enable-demuxer=mov,wav --enable-protocol=file
make -j"${JOBS:-4}"

# Keep the system libraries selected by configure for this compiler.
cat > replacement.mk <<'MAKE'
include ffbuild/config.mak
archives = libavformat/libavformat.a libavcodec/libavcodec.a libavutil/libavutil.a
libs = $(EXTRALIBS-avformat) $(EXTRALIBS-avcodec) $(EXTRALIBS-avutil) $(EXTRALIBS)
libffmpeg.dylib: $(archives)
	$(CC) -dynamiclib -Wl,-install_name,@loader_path/libffmpeg.dylib -Wl,-all_load $^ $(libs) -o $@
ffmpeg.dll: $(archives)
	$(CC) -shared -static -Wl,--export-all-symbols -Wl,--whole-archive $^ -Wl,--no-whole-archive $(libs) -o $@
MAKE
if [[ $(uname -s) == Darwin ]]; then
  make -f replacement.mk libffmpeg.dylib
else
  make -f replacement.mk ffmpeg.dll
  # The replacement must also load outside the MinGW shell and its DLL search path.
  imports=$(LC_ALL=C objdump -p ffmpeg.dll | grep 'DLL Name:')
  printf '%s\n' "$imports"
  if grep -Eqi 'DLL Name: (libwinpthread|libatomic|libgcc_s|libstdc\+\+|msys-)' <<< "$imports"; then
    echo 'Unexpected toolchain DLL in the FFmpeg replacement' >&2
    exit 1
  fi
fi
