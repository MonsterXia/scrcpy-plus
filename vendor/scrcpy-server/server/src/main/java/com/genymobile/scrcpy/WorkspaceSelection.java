package com.genymobile.scrcpy;
// Added by Scrcpy Plus to read a single foreground text selection for the desktop.

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.UiAutomation;
import android.os.Build;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.util.Base64;
import android.view.Display;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;

/** A single authorized read. Never copy an old clip, change the selection or subscribe to clipboard changes. */
public final class WorkspaceSelection {
    private WorkspaceSelection() {
    }

    private static boolean confidential(AccessibilityNodeInfo node) {
        if (node.isPassword() || (Build.VERSION.SDK_INT >= 34 && node.isAccessibilityDataSensitive())) {
            return true;
        }
        int input = node.getInputType();
        int kind = input & InputType.TYPE_MASK_CLASS;
        int variation = input & InputType.TYPE_MASK_VARIATION;
        return (kind == InputType.TYPE_CLASS_NUMBER && variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD)
                || (kind == InputType.TYPE_CLASS_TEXT && (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD
                    || variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD));
    }

    private static AccessibilityWindowInfo foreground(UiAutomation automation) {
        // A new automation service may briefly see no windows. Wait only for
        // window metadata, never retry a selection or cross a focus change.
        long deadline = SystemClock.uptimeMillis() + 750;
        do {
            for (AccessibilityWindowInfo candidate : automation.getWindows()) {
                if (candidate.isFocused() || candidate.isActive()) {
                    return candidate.isFocused() && candidate.isActive() && candidate.getDisplayId() == Display.DEFAULT_DISPLAY
                            && candidate.getType() == AccessibilityWindowInfo.TYPE_APPLICATION ? candidate : null;
                }
            }
            SystemClock.sleep(50);
        } while (SystemClock.uptimeMillis() < deadline);
        return null;
    }

    private static String selection(UiAutomation automation) {
        AccessibilityServiceInfo service = automation.getServiceInfo();
        service.flags |= AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;
        automation.setServiceInfo(service);
        AccessibilityWindowInfo active = foreground(automation);
        AccessibilityNodeInfo root = active != null ? active.getRoot() : null;
        AccessibilityNodeInfo node = root != null ? root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) : null;
        if (node == null || !node.refresh() || root.getWindowId() != node.getWindowId()
                || !node.isFocused() || !node.isVisibleToUser() || confidential(node)) {
            return "unavailable";
        }
        AccessibilityWindowInfo window = node.getWindow();
        if (window == null || active.getId() != window.getId() || !window.isFocused() || !window.isActive() || window.getDisplayId() != Display.DEFAULT_DISPLAY
                || window.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) {
            return "unavailable";
        }
        int start = Math.min(node.getTextSelectionStart(), node.getTextSelectionEnd());
        int end = Math.max(node.getTextSelectionStart(), node.getTextSelectionEnd());
        if (start < 0 || end <= start) {
            return "empty";
        }
        if (!node.getActionList().contains(AccessibilityNodeInfo.AccessibilityAction.ACTION_COPY) || end - start > 65536) {
            return "unavailable";
        }
        CharSequence text = node.getText();
        if (text == null || end > text.length()) {
            return "unavailable";
        }
        String value = text.subSequence(start, end).toString();
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > 65536 || value.indexOf(0) >= 0 || !value.equals(new String(bytes, StandardCharsets.UTF_8))) {
            return "unavailable";
        }
        return "text " + Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    private static String read() throws Exception {
        // Only Android 11+ exposes the display ID needed to disambiguate windows.
        if (Build.VERSION.SDK_INT < 30) {
            return "unsupported";
        }
        HandlerThread events = new HandlerThread("ScrcpyPlusSelection");
        events.start();
        try {
            // The same short-lived shell connection used by Android's UI automation tools.
            Class<?> connection = Class.forName("android.app.IUiAutomationConnection");
            Object binder = Class.forName("android.app.UiAutomationConnection").getConstructor().newInstance();
            UiAutomation automation = UiAutomation.class.getConstructor(Looper.class, connection).newInstance(events.getLooper(), binder);
            UiAutomation.class.getMethod("connect", int.class).invoke(automation, UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);
            try {
                return selection(automation);
            } finally {
                UiAutomation.class.getMethod("disconnect").invoke(automation);
            }
        } finally {
            events.quitSafely();
        }
    }

    public static void main(String... args) {
        String result;
        try {
            Looper.prepareMainLooper();
            result = read();
        } catch (Throwable ignored) {
            result = "unavailable";
        }
        try {
            PrintStream output = new PrintStream(new FileOutputStream(FileDescriptor.out), true, "UTF-8");
            output.println("SCRCPY_WORKSPACE_SELECTION " + result);
        } catch (Exception ignored) {
            // No raw text or exception details in logs.
        } finally {
            System.exit(0);
        }
    }
}
