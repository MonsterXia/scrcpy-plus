// SPDX-License-Identifier: MIT
import AppKit
import SystemExtensions

// Only the private streaming invocation can ask for camera access. A normal
// launch manages the extension, without selecting or transmitting any mirror.
if CommandLine.arguments.dropFirst().elementsEqual(["--stream"]) {
    DispatchQueue.global(qos: .userInitiated).async { exit(runWriter()) }
    dispatchMain()
}

private func text(_ key: String) -> String {
    NSLocalizedString(key, comment: "Scrcpy Plus Camera")
}

private final class Manager: NSObject, NSApplicationDelegate, OSSystemExtensionRequestDelegate {
    private var window: NSWindow!
    private let status = NSTextField(wrappingLabelWithString: text("instructions"))
    private lazy var enable = NSButton(title: text("enable"), target: self, action: #selector(activate))
    private lazy var remove = NSButton(title: text("remove"), target: self, action: #selector(deactivate))
    private var pending: OSSystemExtensionRequest?
    private var removing = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 210),
                          styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = CameraFormat.name
        window.isReleasedWhenClosed = false
        let actions = NSStackView(views: [remove, enable])
        actions.spacing = 12
        let stack = NSStackView(views: [status, actions])
        stack.orientation = .vertical
        stack.spacing = 20
        stack.edgeInsets = NSEdgeInsets(top: 22, left: 24, bottom: 22, right: 24)
        stack.alignment = .leading
        status.widthAnchor.constraint(equalToConstant: 412).isActive = true
        window.contentView = stack
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    private func confirm(_ key: String, action: String) -> Bool {
        let alert = NSAlert()
        alert.messageText = text(key)
        alert.addButton(withTitle: text("cancel"))
        alert.addButton(withTitle: text(action))
        return alert.runModal() == .alertSecondButtonReturn
    }

    @objc private func activate() { submit(removal: false) }
    @objc private func deactivate() {
        if confirm("confirmRemoval", action: "remove") { submit(removal: true) }
    }

    private func submit(removal: Bool) {
        guard pending == nil else { return }
        let id = CameraFormat.extensionID
        let request = removal
            ? OSSystemExtensionRequest.deactivationRequest(forExtensionWithIdentifier: id, queue: .main)
            : OSSystemExtensionRequest.activationRequest(forExtensionWithIdentifier: id, queue: .main)
        pending = request
        removing = removal
        enable.isEnabled = false
        remove.isEnabled = false
        status.stringValue = text("pending")
        request.delegate = self
        OSSystemExtensionManager.shared.submitRequest(request)
    }

    func requestNeedsUserApproval(_ request: OSSystemExtensionRequest) {
        if pending === request { status.stringValue = text("approval") }
    }

    func request(_ request: OSSystemExtensionRequest,
                 actionForReplacingExtension existing: OSSystemExtensionProperties,
                 withExtension replacement: OSSystemExtensionProperties) -> OSSystemExtensionRequest.ReplacementAction {
        guard pending === request, !removing else { return .cancel }
        return confirm("confirmReplacement", action: "replace") ? .replace : .cancel
    }

    private func finish(_ message: String) {
        pending = nil
        enable.isEnabled = true
        remove.isEnabled = true
        status.stringValue = message
    }

    func request(_ request: OSSystemExtensionRequest, didFinishWithResult result: OSSystemExtensionRequest.Result) {
        guard pending === request else { return }
        switch result {
        case .completed: finish(text(removing ? "removed" : "enabled"))
        case .willCompleteAfterReboot: finish(text("restart"))
        @unknown default: finish(text("unknown"))
        }
    }

    func request(_ request: OSSystemExtensionRequest, didFailWithError error: Error) {
        if pending === request { finish(text("failed") + " " + error.localizedDescription) }
    }
}

private let manager = Manager()
let application = NSApplication.shared
application.setActivationPolicy(.regular)
application.delegate = manager
application.run()
