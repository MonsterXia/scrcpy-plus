// SPDX-License-Identifier: MIT
import ApplicationServices
import Foundation

func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &value) == .success else { return nil }
    return value
}

func pressButton(_ element: AXUIElement, identifier: String, depth: Int = 0) -> Bool {
    guard depth < 16 else { return false }
    if attribute(element, kAXRoleAttribute) as? String == kAXButtonRole,
       attribute(element, kAXIdentifierAttribute) as? String == identifier {
        return AXUIElementPerformAction(element, kAXPressAction as CFString) == .success
    }
    let children = attribute(element, kAXChildrenAttribute) as? [AXUIElement] ?? []
    return children.contains { pressButton($0, identifier: identifier, depth: depth + 1) }
}

let args = CommandLine.arguments
guard args.count == 4, let pid = pid_t(args[1]), pid > 0,
      ["CancelButton", "OKButton"].contains(args[3]), AXIsProcessTrusted() else {
    fputs("Expected an accessible test PID, picker title and button identifier\n", stderr)
    exit(1)
}
let app = AXUIElementCreateApplication(pid)
var sawPanel = false
let deadline = Date(timeIntervalSinceNow: 6)
while Date() < deadline {
    let windows = attribute(app, kAXWindowsAttribute) as? [AXUIElement] ?? []
    for window in windows where attribute(window, kAXTitleAttribute) as? String == args[2] {
        sawPanel = true
        if pressButton(window, identifier: args[3]) { exit(0) }
    }
    Thread.sleep(forTimeInterval: 0.05)
}
fputs(sawPanel ? "The test folder panel did not expose the requested button\n" : "The test folder panel was not visible to accessibility\n", stderr)
exit(1)
