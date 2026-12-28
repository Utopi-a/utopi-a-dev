package dev.utopia.nowplaying;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.Switch;
import android.widget.TextView;
import java.util.EnumMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private Settings settings;
    private PlaybackMonitor monitor;
    private ComponentName listener;
    private TextView status;
    private EditText tokenInput;
    private Button enable;
    private Button disable;
    private final Map<Player, Switch> players = new EnumMap<>(Player.class);
    private Switch artwork;
    private Switch history;
    private TextView historyStatus;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        settings = new Settings(this);
        monitor = PlaybackMonitor.get(this);
        listener = new ComponentName(this, MediaListenerService.class);
        status = findViewById(R.id.status);
        tokenInput = findViewById(R.id.token);
        enable = findViewById(R.id.enable);
        disable = findViewById(R.id.disable);
        artwork = findViewById(R.id.artwork);
        history = findViewById(R.id.history);
        historyStatus = findViewById(R.id.history_status);

        enable.setOnClickListener(view -> turnOn());
        disable.setOnClickListener(
                view -> {
                    monitor.turnOff();
                    render();
                });
        players.put(Player.POWERAMP, findViewById(R.id.share_poweramp));
        players.put(Player.YOUTUBE_MUSIC, findViewById(R.id.share_youtube_music));
        // つまみのドラッグはクリックとして届かないため、表示の切り替わりを受け取る。
        // render() などで表示を設定に合わせたときは、設定と一致するので何もしない。
        players.forEach(
                (player, view) ->
                        view.setOnCheckedChangeListener(
                                (button, checked) -> {
                                    if (checked != monitor.shares(player)) changeSharing(player);
                                }));
        artwork.setOnCheckedChangeListener(
                (button, checked) -> {
                    if (checked == settings.artworkEnabled()) return;
                    if (!monitor.setArtworkEnabled(checked)) showSaveFailure();
                });
        history.setOnCheckedChangeListener(
                (button, checked) -> {
                    boolean enabled = monitor.historyState() == ListenConsent.State.ON;
                    if (checked != enabled) confirmHistoryChange();
                });
        findViewById(R.id.access).setOnClickListener(view -> openAccessSettings());
    }

    @Override
    protected void onResume() {
        super.onResume();
        monitor.setStatusListener(this::render);
        monitor.reconnect();
        render();
    }

    @Override
    protected void onPause() {
        monitor.setStatusListener(null);
        super.onPause();
    }

    private void turnOn() {
        String typed = tokenInput.getText().toString().trim();
        String token = typed.isEmpty() ? settings.token() : typed;
        if (token.isEmpty()) {
            tokenInput.setError(getString(R.string.token_missing));
            return;
        }
        // 空白や改行、全角文字はヘッダーに載せられない。
        if (!token.matches("[!-~]+")) {
            tokenInput.setError(getString(R.string.token_invalid));
            return;
        }
        tokenInput.setError(null);
        monitor.turnOn(token);
        render();
    }

    private void changeSharing(Player player) {
        boolean sharing = !monitor.shares(player);
        // 未送信の件数は DB エラーで実際とずれうるため、0 件でも確認を省かない。
        if (!sharing || monitor.historyState() != ListenConsent.State.ON) {
            setShared(player, sharing);
            return;
        }
        Switch view = players.get(player);
        // 確認を取り消したときに表示だけが切り替わったままにならないよう、いったん戻す。
        view.setChecked(false);
        new AlertDialog.Builder(this)
                .setTitle(R.string.share_pending_title)
                .setMessage(getString(R.string.share_pending_message, view.getText()))
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(
                        R.string.share_pending_confirm, (dialog, which) -> setShared(player, true))
                .show();
    }

    private void setShared(Player player, boolean shared) {
        boolean saved = monitor.setShared(player, shared);
        render();
        if (!saved) showSaveFailure();
    }

    private void showSaveFailure() {
        new AlertDialog.Builder(this)
                .setMessage(R.string.share_save_failed)
                .setPositiveButton(android.R.string.ok, null)
                .show();
    }

    private void confirmHistoryChange() {
        ListenConsent.State state = monitor.historyState();
        if (state == ListenConsent.State.CLEARING) {
            render();
            return;
        }
        boolean enabling = state == ListenConsent.State.OFF;
        // 確認を取り消したときに表示だけが切り替わったままにならないよう、いったん戻す。
        history.setChecked(!enabling);
        String message =
                enabling
                        ? getString(R.string.history_enable_message)
                        : getString(R.string.history_disable_message, monitor.pendingListens());
        new AlertDialog.Builder(this)
                .setTitle(
                        enabling ? R.string.history_enable_title : R.string.history_disable_title)
                .setMessage(message)
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(
                        enabling
                                ? R.string.history_enable_confirm
                                : R.string.history_disable_confirm,
                        (dialog, which) -> {
                            monitor.setHistoryEnabled(enabling);
                            render();
                        })
                .show();
    }

    private void openAccessSettings() {
        Intent intent = new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            intent =
                    new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                            .putExtra(
                                    android.provider.Settings
                                            .EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                                    listener.flattenToString());
        }
        startActivity(intent);
    }

    private void render() {
        status.setText(statusText());
        players.forEach((player, view) -> view.setChecked(monitor.shares(player)));
        artwork.setChecked(settings.artworkEnabled());
        renderHistory();
        boolean on = settings.mode() == Settings.Mode.ON;
        if (on) tokenInput.setText("");
        tokenInput.setVisibility(on ? View.GONE : View.VISIBLE);
        enable.setVisibility(on ? View.GONE : View.VISIBLE);
        enable.setEnabled(!monitor.validating());
        disable.setVisibility(on ? View.VISIBLE : View.GONE);
        tokenInput.setHint(
                settings.token().isEmpty() ? R.string.token_hint : R.string.token_hint_saved);
        int failure = monitor.takeValidationFailure();
        if (failure == MusicApi.OK) return;
        tokenInput.setError(
                getString(
                        failure == MusicApi.UNAUTHORIZED
                                ? R.string.token_invalid
                                : R.string.token_unreachable));
        tokenInput.requestFocus();
    }

    private void renderHistory() {
        ListenConsent.State state = monitor.historyState();
        boolean enabled = state == ListenConsent.State.ON;
        boolean storageFailed = monitor.historyProblem() == ListenHistory.Problem.STORAGE;
        history.setChecked(enabled);
        history.setEnabled(state != ListenConsent.State.CLEARING);
        int pending = monitor.sendableListens();
        int held = monitor.pendingListens() - pending;
        String text = "";
        if (state == ListenConsent.State.CLEARING) {
            text =
                    getString(
                            storageFailed
                                    ? R.string.history_clear_failed
                                    : R.string.history_clearing);
        } else if (enabled && storageFailed) {
            text = getString(R.string.history_storage_failed);
        } else if (enabled && pending > 0) {
            int format = R.string.history_pending;
            if (settings.mode() != Settings.Mode.ON) format = R.string.history_paused;
            else if (monitor.historyProblem() == ListenHistory.Problem.UPLOAD) {
                format = R.string.history_upload_failed;
            }
            text = getString(format, pending);
        }
        if (enabled && held > 0) {
            text += (text.isEmpty() ? "" : "\n") + getString(R.string.history_held, held);
        }
        historyStatus.setText(text);
        historyStatus.setVisibility(text.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private int statusText() {
        if (monitor.validating()) return R.string.status_validating;
        switch (settings.mode()) {
            case OFF:
                return R.string.status_off;
            case REJECTED:
                return R.string.status_rejected;
            default:
                break;
        }
        // オフにする前の曲の停止を送れていない間は、下でその失敗を伝える。
        if (monitor.sharesNothing() && monitor.delivery() != PlaybackReporter.Delivery.FAILING) {
            return R.string.status_no_players;
        }
        if (!monitor.hasAccess()) return R.string.status_needs_access;
        if (!monitor.connected()) return R.string.status_connecting;
        switch (monitor.delivery()) {
            case SHARING:
                return R.string.status_sharing;
            case FAILING:
                return R.string.status_failing;
            default:
                return R.string.status_waiting;
        }
    }
}
