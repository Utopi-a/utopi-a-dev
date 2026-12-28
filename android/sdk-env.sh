# build.sh と test.sh が読み込む。JAVA_HOME と ANDROID_HOME が無ければ Homebrew の配置から探す。
if [[ -z "${JAVA_HOME:-}" ]]; then
  JAVA_HOME="$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home"
fi
export JAVA_HOME
export PATH="$JAVA_HOME/bin:$PATH"

SDK="${ANDROID_HOME:-$(brew --prefix)/share/android-commandlinetools}"
BUILD_TOOLS="$SDK/build-tools/35.0.0"
PLATFORM_JAR="$SDK/platforms/android-35/android.jar"
