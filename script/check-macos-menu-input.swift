// SPDX-License-Identifier: MIT
// Used only by check-window-context-menu.mjs --macos-native-input.
import ApplicationServices
import Foundation

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &result) == .success else { return nil }
    return result
}

let args = CommandLine.arguments
guard args.count == 6, let pid = pid_t(args[1]), pid > 0,
      let x = Float(args[3]), let y = Float(args[4]), ["escape", "choose"].contains(args[2])
else { fail("Expected a process ID, escape or choose, popup x/y and the Select All label") }
guard AXIsProcessTrusted() && CGPreflightPostEventAccess() else {
    fail("The macOS native-input probe needs Accessibility and permission to post events")
}

let app = AXUIElementCreateApplication(pid)
let deadline = Date(timeIntervalSinceNow: 5)
while Date() < deadline {
    // Hit-test inside the test window's popup, then find the localized command in that menu.
    var hit: AXUIElement?
    if AXUIElementCopyElementAtPosition(app, x + 16, y + 12, &hit) == .success, let hit,
       attribute(hit, kAXRoleAttribute) as? String == kAXMenuItemRole,
       let parent = attribute(hit, kAXParentAttribute), CFGetTypeID(parent) == AXUIElementGetTypeID() {
        let menu = parent as! AXUIElement
        let items = attribute(menu, kAXChildrenAttribute) as? [AXUIElement] ?? []
        if let selectAll = items.first(where: { attribute($0, kAXTitleAttribute) as? String == args[5] }) {
            if args[2] == "choose" {
                guard AXUIElementPerformAction(selectAll, kAXPressAction as CFString) == .success else {
                    fail("The native menu rejected AXPress")
                }
            } else {
                for down in [true, false] {
                    guard let event = CGEvent(keyboardEventSource: nil, virtualKey: 53, keyDown: down) else {
                        fail("Unable to create Escape key event")
                    }
                    event.postToPid(pid)
                    Thread.sleep(forTimeInterval: 0.03)
                }
            }
            exit(0)
        }
    }
    Thread.sleep(forTimeInterval: 0.025)
}
fail("The localized native menu did not appear at the terminal popup position")
