package dev.utopia.nowplaying;

/**
 * 履歴を記録・送信してよいか。オフにしたら、残った履歴を消し終えるまでオンに戻せない。
 * どのスレッドからでも呼べる。
 */
final class ListenConsent {
    enum State { OFF, CLEARING, ON }

    private State state;
    /** オンにするたびに変わる。オフにする前に読み出した履歴を、オンに戻した後に送らないために使う。 */
    private long generation;

    ListenConsent(boolean enabled, boolean hasStoredListens) {
        if (enabled) state = State.ON;
        else state = hasStoredListens ? State.CLEARING : State.OFF;
    }

    synchronized State state() {
        return state;
    }

    synchronized long generation() {
        return generation;
    }

    /** generation を得てから今まで、ずっとオンだったか。 */
    synchronized boolean allows(long generation) {
        return state == State.ON && this.generation == generation;
    }

    /** 残った履歴を消し終えていなければ、何もせず false を返す。 */
    synchronized boolean enable() {
        if (state != State.OFF) return false;
        state = State.ON;
        generation++;
        return true;
    }

    /** オンでなければ、何もせず false を返す。 */
    synchronized boolean disable() {
        if (state != State.ON) return false;
        state = State.CLEARING;
        return true;
    }

    synchronized void finishClearing() {
        if (state == State.CLEARING) state = State.OFF;
    }
}
