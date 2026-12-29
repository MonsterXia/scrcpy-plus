package com.genymobile.scrcpy.control;
// Added by Scrcpy Plus to cancel only the current controller's unfinished single-finger touch.

import com.genymobile.scrcpy.device.Device;

import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;

/** Used only on one controller's receive thread, including its exit path. */
final class FingerTouch {
    private static final long POINTER_ID_FINGER = -2;
    private final MotionEvent.PointerProperties[] properties = {new MotionEvent.PointerProperties()};
    private final MotionEvent.PointerCoords[] coords = {new MotionEvent.PointerCoords()};
    private boolean active;
    private int displayId;
    private long downTime;

    boolean inject(MotionEvent event, long pointerId, int targetDisplayId) {
        if (!Device.injectEvent(event, targetDisplayId, Device.INJECT_MODE_ASYNC)) {
            return false;
        }
        if (event.getSource() != InputDevice.SOURCE_TOUCHSCREEN) {
            return true;
        }

        // The desktop uses one finger. Never cancel a different or multi-pointer gesture.
        if (pointerId != POINTER_ID_FINGER || event.getPointerCount() != 1) {
            if (displayId == targetDisplayId) {
                active = false;
            }
        } else if (event.getAction() == MotionEvent.ACTION_DOWN) {
            // The controller reuses its pointer arrays for other events, including scroll.
            event.getPointerProperties(0, properties[0]);
            event.getPointerCoords(0, coords[0]);
            downTime = event.getDownTime();
            displayId = targetDisplayId;
            active = true;
        } else if (displayId == targetDisplayId && (event.getAction() == MotionEvent.ACTION_UP || event.getAction() == MotionEvent.ACTION_CANCEL)) {
            active = false;
        }
        return true;
    }

    void cancel() {
        if (!active) {
            return;
        }
        active = false;
        // UP could click the old target. CANCEL ends the gesture on the original display
        // without depending on a future connection or reusing an old event timestamp.
        MotionEvent cancel = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), MotionEvent.ACTION_CANCEL, 1,
                properties, coords, 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0);
        try {
            Device.injectEvent(cancel, displayId, Device.INJECT_MODE_ASYNC);
        } finally {
            cancel.recycle();
        }
    }
}
