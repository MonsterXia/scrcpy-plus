// SPDX-License-Identifier: MIT
package io.scrcpyplus.notifications;

import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

// Listener callbacks and Activity lifecycle run on the main thread (API 28+).
// A system grant alone never creates a subscription or reads existing entries.
public final class Listener extends NotificationListenerService {
    private static volatile Listener bound;
    static MainActivity foreground;

    static boolean allowed(Context context) {
        try {
            return bound != null && context.getSystemService(NotificationManager.class)
                    .isNotificationListenerAccessGranted(new ComponentName(context, Listener.class));
        } catch (RuntimeException unavailable) {
            return false;
        }
    }

    @Override public void onListenerConnected() {
        bound = this;
        if (foreground != null) foreground.permissionChanged();
    }

    @Override public void onListenerDisconnected() {
        if (bound != this) return;
        bound = null;
        if (foreground != null) foreground.permissionChanged();
    }

    @Override public void onDestroy() {
        onListenerDisconnected();
        super.onDestroy();
    }

    @Override public void onNotificationPosted(StatusBarNotification event) {
        if (bound == this && foreground != null) foreground.event(event, false);
    }

    @Override public void onNotificationRemoved(StatusBarNotification event) {
        if (bound == this && foreground != null) foreground.event(event, true);
    }
}
