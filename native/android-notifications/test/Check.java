// SPDX-License-Identifier: MIT
package io.scrcpyplus.notifications;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.function.Supplier;

// Run on the host with the matching SDK JsonReader source. No Android runtime.
public final class Check {
    private static final String HELLO =
            "{\"version\":1,\"code\":\"1aec4020\",\"apps\":[\"io.example.demo\"],\"body\":false}";

    private static Request parse(String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        return Request.parse(bytes, bytes.length);
    }

    private static void reject(String json) {
        try {
            parse(json);
            throw new AssertionError("Accepted invalid request");
        } catch (IOException | IllegalStateException expected) {}
    }

    public static void main(String[] args) throws Exception {
        Request hidden = parse(HELLO);
        assert !hidden.body && hidden.code.equals("1aec4020") && hidden.apps.size() == 1;
        reject(HELLO.replace("false", "\"false\""));
        reject(HELLO.replace("\"1aec4020\"", "12345678"));
        reject(HELLO.replace("1aec4020", "aBc12345"));
        reject(HELLO.replace("io.example.demo", "*"));
        reject(HELLO.replace("\"io.example.demo\"", ""));
        reject(HELLO.replace("io.example.demo", "io.example.demo\",\"io.example.demo"));
        reject(HELLO.replace("false", "true,\"body\":false"));
        reject(HELLO.replace("false", "false,\"other\":true"));
        reject(HELLO.replace("1,", "2,"));
        reject(HELLO + "{}");
        String app = "io.example.demo";
        Supplier<String> never = () -> { throw new AssertionError("Unexpected read"); };
        Events events = new Events(hidden, 100);
        assert events.update(app, 100, false, never, never::get) == null;
        assert events.update(app + ".other", 101, false, never, never::get) == null;
        Events.Change first = events.update(app, 101, false, () -> "key", never::get);
        assert first.body == null && UUID.fromString(first.id).version() == 4;
        assert events.update(app, 102, false, () -> "key", never::get).id.equals(first.id);
        assert events.update(app, 102, true, () -> "key", never::get).id.equals(first.id);
        assert events.update(app, 102, true, () -> "key", never::get) == null;
        assert !events.update(app, 103, false, () -> "key", never::get).id.equals(first.id);
        Events next = new Events(parse(HELLO.replace("false", "true")), 200);
        assert next.update(app, 201, true, () -> "key", never::get) == null;
        assert next.update(app, 201, false, () -> "key", () -> "x".repeat(255) + "📱").body.length() == 255;
        assert next.update(app, 202, false, () -> "key", () -> "x".repeat(300)).body.length() == 256;
        checkRevocation(parse(HELLO.replace("false", "true")));
        System.out.println("PASS request validation, filtering, private IDs, removal, fresh consent, body limits and queued revocation");
    }

    private static void checkRevocation(Request request) throws IOException {
        Session.Writer never = bytes -> { throw new AssertionError("Sent after revocation"); };
        Session queued = new Session(request);
        assert queued.approve();
        queued.flush(() -> true, bytes -> {});
        assert queued.enqueue("private");
        assert queued.enqueue("second");
        queued.flush(() -> false, never);
        assert "permission".equals(queued.terminal) && !queued.ready;
        assert !queued.enqueue("late");
        queued.flush(() -> { throw new AssertionError("Pending frame retained"); }, never);

        Session midBatch = new Session(request);
        assert midBatch.approve();
        assert midBatch.enqueue("private");
        int[] written = {0};
        midBatch.flush(() -> written[0] == 0, bytes -> written[0]++);
        assert written[0] == 1 && "permission".equals(midBatch.terminal);

        Session duringCheck = new Session(request);
        assert duringCheck.approve();
        duringCheck.flush(() -> {
            duringCheck.end("denied");
            return true;
        }, never);
        assert "denied".equals(duringCheck.terminal);
    }
}
