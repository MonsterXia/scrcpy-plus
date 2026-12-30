// SPDX-License-Identifier: MIT
package io.scrcpyplus.notifications;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.function.BooleanSupplier;

final class Session {
    final Request request;
    private final ArrayDeque<byte[]> queue = new ArrayDeque<>();
    volatile boolean ready;
    volatile String terminal;

    Session(Request request) {
        this.request = request;
    }

    synchronized boolean enqueue(String json) {
        if (terminal != null) return false;
        if (queue.size() == 32) {
            end("denied");
            return false;
        }
        queue.add((json + "\n").getBytes(StandardCharsets.UTF_8));
        return true;
    }

    synchronized boolean approve() {
        if (!enqueue("{\"type\":\"ready\"}")) return false;
        ready = true;
        return true;
    }

    synchronized void end(String reason) {
        if (terminal != null) return;
        terminal = reason;
        ready = false;
        for (byte[] bytes : queue) Arrays.fill(bytes, (byte) 0);
        queue.clear();
    }

    private synchronized byte[] take() {
        return queue.poll();
    }

    interface Writer {
        void send(byte[] bytes) throws IOException;
    }

    // Recheck the system grant for every queued frame. Neither the permission
    // lookup nor socket I/O may hold the lock used by foreground revocation.
    void flush(BooleanSupplier allowed, Writer writer) throws IOException {
        byte[] bytes;
        while ((bytes = take()) != null) {
            try {
                if (!allowed.getAsBoolean()) {
                    end("permission");
                    return;
                }
                if (terminal != null) return;
                writer.send(bytes);
            } finally {
                Arrays.fill(bytes, (byte) 0);
            }
        }
    }
}
