// SPDX-License-Identifier: MIT
package android.view;

public final class MotionEvent {
    public static final int ACTION_DOWN = 0, ACTION_UP = 1, ACTION_MOVE = 2, ACTION_CANCEL = 3, ACTION_POINTER_DOWN = 5;
    public static final class PointerProperties { public int id, toolType; }
    public static final class PointerCoords { public float x, y, pressure; }

    public int source = InputDevice.SOURCE_TOUCHSCREEN, count = 1;
    public long downTime = 12345L, eventTime = 12345L;
    public PointerProperties properties = new PointerProperties();
    public PointerCoords coords = new PointerCoords();
    public boolean recycled;
    private final int action;

    public MotionEvent(int action) { this.action = action; }
    public int getAction() { return action; }
    public int getSource() { return source; }
    public int getPointerCount() { return count; }
    public long getDownTime() { return downTime; }

    public void getPointerProperties(int index, PointerProperties out) {
        assert index == 0 && !recycled;
        out.id = properties.id;
        out.toolType = properties.toolType;
    }

    public void getPointerCoords(int index, PointerCoords out) {
        assert index == 0 && !recycled;
        out.x = coords.x;
        out.y = coords.y;
        out.pressure = coords.pressure;
    }

    public static MotionEvent obtain(long downTime, long time, int action, int count, PointerProperties[] properties,
            PointerCoords[] coords, int meta, int buttons, float precisionX, float precisionY, int device, int edge, int source, int flags) {
        assert meta == 0 && buttons == 0 && precisionX == 1 && precisionY == 1 && device == 0 && edge == 0 && flags == 0;
        MotionEvent event = new MotionEvent(action);
        event.downTime = downTime;
        event.eventTime = time;
        event.source = source;
        event.count = count;
        event.properties = properties[0];
        event.coords = coords[0];
        return event;
    }

    public void recycle() {
        assert !recycled;
        recycled = true;
    }
}
