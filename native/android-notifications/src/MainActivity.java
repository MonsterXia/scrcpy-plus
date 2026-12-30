// SPDX-License-Identifier: MIT
package io.scrcpyplus.notifications;

import android.app.Activity;
import android.app.Notification;
import android.content.Intent;
import android.os.Bundle;
import android.os.Process;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.security.NoSuchAlgorithmException;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private ScrollView screen;
    private LinearLayout panel;
    private boolean resumed;
    private Relay relay;
    private String address;
    private Relay.Session session;
    private Events events;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        screen = new ScrollView(this);
        screen.setFitsSystemWindows(true);
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        int margin = Math.round(20 * getResources().getDisplayMetrics().density);
        panel.setPadding(margin, margin, margin, margin);
        screen.addView(panel);
        setContentView(screen);
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        focus(hasWindowFocus());
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        focus(focused);
    }

    @Override protected void onPause() {
        resumed = false;
        focus(false);
        super.onPause();
    }

    private void focus(boolean focused) {
        if (resumed && focused && !isFinishing() && !isDestroyed()) {
            if (Listener.foreground != null && Listener.foreground != this)
                Listener.foreground.focus(false);
            Listener.foreground = this;
            if (relay == null) {
                relay = new Relay(this);
                relay.start();
            }
        } else {
            if (Listener.foreground == this) Listener.foreground = null;
            clear("denied");
            if (relay != null) relay.stopped = true;
            relay = null;
        }
    }

    private boolean active() {
        return Listener.foreground == this && resumed && hasWindowFocus() && !isFinishing() && !isDestroyed();
    }

    private void clear(String reason) {
        if (session != null) session.end(reason);
        session = null;
        address = null;
        events = null;
        panel.removeAllViews();
        screen.scrollTo(0, 0);
    }

    void listening(Relay source, String code) {
        if (source != relay || !active()) return;
        address = code;
        idle();
    }

    void unavailable(Relay source) {
        if (source != relay) return;
        clear("denied");
        text(R.string.error);
    }

    void closed(Relay source) {
        if (source != relay) return;
        clear("denied");
        relay = null;
        focus(hasWindowFocus());
    }

    void permissionChanged() {
        if (session != null) clear("permission");
        else if (address != null) idle();
    }

    private void idle() {
        panel.removeAllViews();
        text(R.string.app_name).setTextSize(23);
        text(R.string.notice);
        if (!Listener.allowed(this)) text(R.string.permission);
        button(R.string.settings, v -> {
            try {
                startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
            } catch (RuntimeException unavailable) {
                text(R.string.unavailable);
            }
        });
        text(R.string.idle);
        code(address);
    }

    void offer(Relay source, Relay.Session incoming) {
        if (source != relay || !active() || incoming.terminal != null) {
            incoming.end("denied");
            return;
        }
        clear("denied");
        if (!Listener.allowed(this)) {
            incoming.end("permission");
            return;
        }
        session = incoming;
        incoming.enqueue("{\"type\":\"waiting\"}");
        text(R.string.check).setTextSize(21);
        code(incoming.request.code);
        packages(incoming.request);
        CheckBox match = check(R.string.confirm);
        CheckBox body = incoming.request.body ? check(R.string.include) : null;
        if (body == null) text(R.string.metadata);
        Button allow = button(R.string.allow, v -> {
            if (session != incoming || !active() || !match.isChecked() || (body != null && !body.isChecked())) return;
            if (!Listener.allowed(this)) {
                clear("permission");
                return;
            }
            if (!incoming.approve()) return;
            events = new Events(incoming.request, System.currentTimeMillis());
            panel.removeAllViews();
            screen.scrollTo(0, 0);
            text(R.string.active).setTextSize(21);
            button(R.string.stop, stop -> {
                if (session == incoming) clear("denied");
            });
            text(body == null ? R.string.metadata : R.string.visible);
            packages(incoming.request);
        });
        allow.setEnabled(false);
        View.OnClickListener update = v -> allow.setEnabled(match.isChecked() && (body == null || body.isChecked()));
        match.setOnClickListener(update);
        if (body != null) body.setOnClickListener(update);
        button(R.string.deny, v -> {
            if (session == incoming) clear("denied");
        });
    }

    private TextView text(int label) {
        TextView view = new TextView(this);
        view.setText(label);
        view.setTextSize(17);
        view.setPadding(0, 12, 0, 12);
        panel.addView(view);
        return view;
    }

    private void code(String value) {
        TextView code = text(R.string.app_name);
        code.setText(value);
        code.setTextSize(32);
        code.setTextDirection(View.TEXT_DIRECTION_LTR);
    }

    private void packages(Request request) {
        text(R.string.packages);
        TextView apps = text(R.string.app_name);
        apps.setText(String.join("\n", request.apps));
        apps.setTextDirection(View.TEXT_DIRECTION_LTR);
        apps.setTextIsSelectable(false);
    }

    private Button button(int label, View.OnClickListener click) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setFilterTouchesWhenObscured(true);
        button.setOnClickListener(click);
        panel.addView(button);
        return button;
    }

    private CheckBox check(int label) {
        CheckBox box = new CheckBox(this);
        box.setText(label);
        box.setFilterTouchesWhenObscured(true);
        panel.addView(box);
        return box;
    }

    void event(StatusBarNotification event, boolean removed) {
        Relay.Session current = session;
        if (current == null || !current.ready || current.terminal != null) return;
        if (!active() || !Listener.allowed(this)) {
            clear("permission");
            return;
        }
        if (!Process.myUserHandle().equals(event.getUser())) return;
        try {
            Events.Change change = events.update(event.getPackageName(), event.getPostTime(),
                    removed, event::getKey, () -> {
                        Bundle extras = event.getNotification().extras;
                        return extras == null ? null : extras.getCharSequence(Notification.EXTRA_TEXT);
                    });
            if (change == null) return;
            JSONObject message = new JSONObject().put("type", removed ? "remove" : "post")
                    .put("app", event.getPackageName()).put("id", change.id);
            if (change.body != null) message.put("body", change.body);
            if (!current.enqueue(message.toString())) clear("denied");
        } catch (NoSuchAlgorithmException | JSONException | RuntimeException invalid) {
            clear("denied");
        }
    }
}
