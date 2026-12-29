#!/usr/bin/env bash
# Android に依存しない部分（送信の判断・画像の選別・JSON・HTTP）を手元の JVM で検証する。
set -euo pipefail
cd "$(dirname "$0")"
source ./sdk-env.sh

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
code=src/dev/utopia/nowplaying
javac -encoding UTF-8 -d "$work" \
  "$code/Playback.java" "$code/ListenTracker.java" "$code/PlaybackReporter.java" "$code/MusicApi.java" \
  "$code/ListenUploadPolicy.java" "$code/ListenConsent.java" "$code/Player.java" "$code/PlayerSharing.java" \
  "$code/Artwork.java" "$code/ArtworkMatcher.java" "$code/KeepAlivePolicy.java" \
  test/dev/utopia/nowplaying/NowPlayingTest.java
java -cp "$work" dev.utopia.nowplaying.NowPlayingTest
