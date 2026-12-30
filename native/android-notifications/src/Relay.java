// SPDX-License-Identifier: MIT
package io.scrcpyplus.notifications;

import android.net.LocalServerSocket;
import android.net.LocalSocket;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructPollfd;
import java.io.FileDescriptor;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

// One socket worker per process. A foreground change retires the entire
// channel, including its listening socket, outstanding proposal and backlog.
final class Relay implements Runnable {
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private static final SecureRandom RANDOM = new SecureRandom();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final MainActivity owner;
    volatile boolean stopped;

    Relay(MainActivity owner) {
        this.owner = owner;
    }

    void start() {
        WORKER.execute(this);
    }

    static final class Session {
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
            queue.add(line(json));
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

        // Never hold a lock across I/O. A full socket buffer or partial frame
        // fails closed rather than blocking the UI or accumulating private data.
        void flush(FileDescriptor fd) throws IOException, ErrnoException {
            byte[] bytes;
            while ((bytes = take()) != null) {
                try {
                    if (terminal == null) write(fd, bytes);
                } finally {
                    Arrays.fill(bytes, (byte) 0);
                }
            }
        }
    }

    private static byte[] line(String text) {
        return (text + "\n").getBytes(StandardCharsets.UTF_8);
    }

    private static void write(FileDescriptor fd, byte[] bytes) throws IOException, ErrnoException {
        StructPollfd status = watch(fd);
        status.events |= OsConstants.POLLOUT;
        if (Os.poll(new StructPollfd[] {status}, 0) == 0 || status.revents != OsConstants.POLLOUT)
            throw new IOException();
        if (Os.write(fd, bytes, 0, bytes.length) != bytes.length) throw new IOException();
    }

    private static StructPollfd watch(FileDescriptor fd) {
        StructPollfd poll = new StructPollfd();
        poll.fd = fd;
        poll.events = (short) OsConstants.POLLIN;
        return poll;
    }

    @Override public void run() {
        if (stopped) return;
        String code = String.format(Locale.ROOT, "%08x", RANDOM.nextInt());
        try (LocalServerSocket server = new LocalServerSocket("scrcpyplus.notifications.v1." + code)) {
            main.post(() -> owner.listening(this, code));
            StructPollfd[] poll = {watch(server.getFileDescriptor())};
            while (!stopped) {
                if (Os.poll(poll, 100) == 0 || stopped) continue;
                try (LocalSocket socket = server.accept()) {
                    int uid = socket.getPeerCredentials().getUid();
                    if (uid != 2000 && uid != 0) continue;
                    socket.setSoTimeout(200);
                    socket.setSendBufferSize(8192);
                    serve(server, socket.getFileDescriptor());
                } catch (IOException | ErrnoException | RuntimeException invalidPeer) {
                    // No error text or input from the peer is recorded.
                }
                // Consume the address even if the first request is malformed.
                break;
            }
        } catch (IOException | ErrnoException | RuntimeException unavailable) {
            main.post(() -> owner.unavailable(this));
            return;
        }
        main.post(() -> owner.closed(this));
    }

    private void serve(LocalServerSocket server, FileDescriptor fd) throws IOException, ErrnoException {
        StructPollfd[] poll = {watch(fd), watch(server.getFileDescriptor())};
        byte[] bytes = new byte[4096];
        int length = 0;
        long deadline = SystemClock.elapsedRealtime() + 5000;
        while (!stopped && SystemClock.elapsedRealtime() < deadline) {
            if (Os.poll(poll, 100) == 0) continue;
            if (poll[1].revents != 0) server.accept().close();
            if (poll[0].revents == 0) continue;
            int count = Os.read(fd, bytes, length, bytes.length - length);
            if (count <= 0) return;
            for (int i = length; i < length + count; i++) {
                if (bytes[i] != '\n') continue;
                if (i != length + count - 1) return;
                transfer(server, poll, new Session(Request.parse(bytes, i)));
                return;
            }
            length += count;
            if (length == bytes.length) return;
        }
    }

    private void transfer(LocalServerSocket server, StructPollfd[] poll, Session session)
            throws IOException, ErrnoException {
        Runnable offer = () -> owner.offer(this, session);
        main.post(offer);
        long now = SystemClock.elapsedRealtime();
        long deadline = now + 60000;
        long nextPing = now + 1000;
        try {
            while (!stopped && session.terminal == null) {
                if (Os.poll(poll, 50) > 0) {
                    // EOF, errors and all additional bytes invalidate this client.
                    if (poll[0].revents != 0) return;
                    if (poll[1].revents != 0) server.accept().close();
                }
                now = SystemClock.elapsedRealtime();
                if (!session.ready && now >= deadline) session.end("denied");
                if (now >= nextPing) {
                    if (!Listener.allowed(owner)) session.end("permission");
                    else if (session.ready) session.enqueue("{\"type\":\"ping\"}");
                    nextPing = now + 1000;
                }
                if (!stopped) session.flush(poll[0].fd);
            }
            session.end("denied");
            write(poll[0].fd, line("{\"type\":\"" + session.terminal + "\"}"));
        } finally {
            session.end("denied");
            main.removeCallbacks(offer);
        }
    }
}
