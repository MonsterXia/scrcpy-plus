// SPDX-License-Identifier: MIT
package com.genymobile.scrcpy.device;

import android.view.MotionEvent;

public final class Device {
    public static final int INJECT_MODE_ASYNC = 0;
    public static int calls, display;
    public static MotionEvent last;
    public static boolean accept = true;
    public static RuntimeException failure;

    public static boolean injectEvent(MotionEvent event, int displayId, int mode) {
        assert mode == INJECT_MODE_ASYNC && !event.recycled;
        calls++;
        display = displayId;
        last = event;
        if (failure != null) throw failure;
        return accept;
    }
}
