// SPDX-License-Identifier: MIT
package io.scrcpyplus.notifications;

import android.util.JsonReader;
import android.util.JsonToken;
import java.io.IOException;
import java.io.StringReader;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;

// Reject duplicates and coercions. All data shown on the confirmation screen
// comes from this one bounded line, never from a subsequent socket command.
final class Request {
    final Set<String> apps = new LinkedHashSet<>();
    String code;
    boolean body;

    private Request() {}

    static Request parse(byte[] line, int length) throws IOException {
        String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(line, 0, length)).toString();
        Request request = new Request();
        Set<String> fields = new LinkedHashSet<>();
        try (JsonReader json = new JsonReader(new StringReader(text))) {
            json.beginObject();
            while (json.hasNext()) {
                String name = json.nextName();
                if (!fields.add(name)) throw new IOException();
                switch (name) {
                    case "version":
                        if (json.peek() != JsonToken.NUMBER || !"1".equals(json.nextString())) throw new IOException();
                        break;
                    case "code":
                        if (json.peek() != JsonToken.STRING) throw new IOException();
                        request.code = json.nextString();
                        if (!request.code.matches("[a-f0-9]{8}")) throw new IOException();
                        break;
                    case "apps":
                        json.beginArray();
                        while (json.hasNext()) {
                            if (json.peek() != JsonToken.STRING || request.apps.size() >= 8) throw new IOException();
                            String app = json.nextString();
                            if (app.length() > 255 || !app.matches("[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z][A-Za-z0-9_]*)+")
                                    || !request.apps.add(app)) throw new IOException();
                        }
                        json.endArray();
                        if (request.apps.isEmpty()) throw new IOException();
                        break;
                    case "body":
                        if (json.peek() != JsonToken.BOOLEAN) throw new IOException();
                        request.body = json.nextBoolean();
                        break;
                    default:
                        throw new IOException();
                }
            }
            json.endObject();
            if (fields.size() != 4 || json.peek() != JsonToken.END_DOCUMENT) throw new IOException();
            return request;
        }
    }
}
