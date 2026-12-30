// SPDX-License-Identifier: MIT
package io.scrcpyplus.notifications;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

// Owned by just one accepted request, on the main thread.
final class Events {
    private final Request request;
    private final long acceptedAt;
    private final Map<String, String> ids = new HashMap<>();

    Events(Request request, long acceptedAt) {
        this.request = request;
        this.acceptedAt = acceptedAt;
    }

    static final class Change {
        final String id;
        final String body;

        Change(String id, String body) {
            this.id = id;
            this.body = body;
        }
    }

    Change update(String app, long postedAt, boolean removed,
                  Supplier<String> privateKey, Supplier<CharSequence> body) throws NoSuchAlgorithmException {
        if (postedAt <= acceptedAt || !request.apps.contains(app)) return null;
        // Keep only a local digest for matching updates. No system keys,
        // titles, actions or bodies are retained in the map.
        String key = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256")
                .digest(privateKey.get().getBytes(StandardCharsets.UTF_8)));
        String id = removed ? ids.remove(key) : ids.get(key);
        if (id == null) {
            if (removed) return null;
            if (ids.size() >= 256) throw new IllegalStateException();
            id = UUID.randomUUID().toString();
            ids.put(key, id);
        }
        CharSequence value = !removed && request.body ? body.get() : null;
        if (value == null) return new Change(id, null);
        int end = Math.min(256, value.length());
        if (end > 0 && Character.isHighSurrogate(value.charAt(end - 1))) end--;
        return new Change(id, value.subSequence(0, end).toString());
    }
}
