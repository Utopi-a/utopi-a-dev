package dev.utopia.nowplaying;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

public final class MainActivity extends Activity {
    private Settings settings;
    private PlaybackMonitor monitor;
    private ComponentName listener;
    private TextView status;
    private EditText tokenInput;
    private Button enable;
    private Button disable;
    private boolean validating;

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

        enable.setOnClickListener(view -> turnOn());
        disable.setOnClickListener(
                view -> {
                    monitor.turnOff();
                    render();
                });
        findViewById(R.id.access).setOnClickListener(view -> openAccessSettings());
    }

    @Override
    protected void onResume() {
        super.onResume();
        monitor.setStatusListener(this::render);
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
        validating = true;
        render();
        monitor.turnOn(token, this::onValidated);
    }

    private void onValidated(int result) {
        validating = false;
        if (result == MusicApi.OK) {
            tokenInput.setText("");
        } else {
            tokenInput.setError(
                    getString(
                            result == MusicApi.UNAUTHORIZED
                                    ? R.string.token_invalid
                                    : R.string.token_unreachable));
            tokenInput.requestFocus();
        }
        render();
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
        enable.setEnabled(!validating);
        disable.setEnabled(!validating);
        disable.setVisibility(settings.mode() == Settings.Mode.ON ? View.VISIBLE : View.GONE);
        tokenInput.setHint(
                settings.token().isEmpty() ? R.string.token_hint : R.string.token_hint_saved);
    }

    private int statusText() {
        if (validating) return R.string.status_validating;
        switch (settings.mode()) {
            case OFF:
                return R.string.status_off;
            case REJECTED:
                return R.string.status_rejected;
            default:
                break;
        }
        if (!getSystemService(NotificationManager.class)
                .isNotificationListenerAccessGranted(listener)) {
            return R.string.status_needs_access;
        }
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
