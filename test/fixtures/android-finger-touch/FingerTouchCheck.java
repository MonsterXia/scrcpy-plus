// SPDX-License-Identifier: MIT
package com.genymobile.scrcpy.control;

import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import com.genymobile.scrcpy.device.Device;

import static android.view.MotionEvent.*;

public final class FingerTouchCheck {
    private static final long FINGER = -2;
    private static final int SCREEN = 7;

    private static void inject(FingerTouch touch, MotionEvent event, long pointer, int display) {
        int before = Device.calls;
        boolean accepted = touch.inject(event, pointer, display);
        assert accepted == Device.accept;
        assert Device.calls == before + 1 && Device.last == event && Device.display == display;
    }

    private static void send(FingerTouch touch, int action) {
        inject(touch, new MotionEvent(action), FINGER, SCREEN);
    }

    private static void expectNoCancel(FingerTouch touch) {
        int before = Device.calls;
        touch.cancel();
        assert Device.calls == before : "Unexpected cancellation";
    }

    private static void expectCancel(FingerTouch touch) {
        int before = Device.calls;
        touch.cancel();
        assert Device.calls == before + 1 && Device.display == SCREEN;
        assert Device.last.getAction() == ACTION_CANCEL && Device.last.recycled;
        assert Device.last.source == InputDevice.SOURCE_TOUCHSCREEN && Device.last.count == 1;
        expectNoCancel(touch);
    }

    private static void interruptedGesture() {
        FingerTouch old = new FingerTouch();
        MotionEvent down = new MotionEvent(ACTION_DOWN);
        down.properties.id = 4;
        down.properties.toolType = 1;
        down.coords.x = 20;
        down.coords.y = 35;
        down.coords.pressure = 0.75f;
        inject(old, down, FINGER, SCREEN);
        down.recycle();
        send(old, ACTION_MOVE);
        inject(old, new MotionEvent(ACTION_UP), FINGER, SCREEN + 1);

        FingerTouch next = new FingerTouch();
        expectNoCancel(next);
        MotionEvent nextDown = new MotionEvent(ACTION_DOWN);
        SystemClock.now += 100;
        nextDown.downTime = nextDown.eventTime = SystemClock.now;
        inject(next, nextDown, FINGER, SCREEN);
        SystemClock.now += 200;
        expectCancel(old);
        MotionEvent cancel = Device.last;
        assert cancel.downTime == down.downTime && cancel.eventTime == SystemClock.uptimeMillis();
        assert cancel.properties.id == 4 && cancel.properties.toolType == 1;
        assert cancel.coords.x == 20 && cancel.coords.y == 35 && cancel.coords.pressure == 0.75f;
        expectCancel(next);
        assert Device.last.downTime == nextDown.downTime;
    }

    private static void ignoredOrFinished() {
        FingerTouch touch = new FingerTouch();
        send(touch, ACTION_MOVE);
        expectNoCancel(touch);
        MotionEvent mouse = new MotionEvent(ACTION_DOWN);
        mouse.source = InputDevice.SOURCE_MOUSE;
        inject(touch, mouse, FINGER, SCREEN);
        expectNoCancel(touch);
        inject(touch, new MotionEvent(ACTION_DOWN), -1, SCREEN);
        expectNoCancel(touch);
        for (int action : new int[]{ACTION_UP, ACTION_CANCEL}) {
            send(touch, ACTION_DOWN);
            send(touch, action);
            expectNoCancel(touch);
        }
        send(touch, ACTION_DOWN);
        MotionEvent multi = new MotionEvent(ACTION_POINTER_DOWN);
        multi.count = 2;
        inject(touch, multi, FINGER, SCREEN);
        expectNoCancel(touch);
    }

    private static void injectionFailures() {
        FingerTouch touch = new FingerTouch();
        Device.accept = false;
        send(touch, ACTION_DOWN);
        expectNoCancel(touch);
        Device.accept = true;
        send(touch, ACTION_DOWN);
        Device.accept = false;
        send(touch, ACTION_UP);
        expectCancel(touch); // A rejected UP leaves the gesture active. A rejected CANCEL is never retried.

        Device.accept = true;
        send(touch, ACTION_DOWN);
        int before = Device.calls;
        Device.failure = new IllegalStateException("injection failed");
        try {
            touch.cancel();
            throw new AssertionError("Expected injection failure");
        } catch (IllegalStateException e) {
            assert e == Device.failure;
        }
        Device.failure = null;
        assert Device.calls == before + 1 && Device.last.getAction() == ACTION_CANCEL && Device.last.recycled;
        expectNoCancel(touch);
    }

    public static void main(String[] args) {
        interruptedGesture();
        ignoredOrFinished();
        injectionFailures();
    }
}
