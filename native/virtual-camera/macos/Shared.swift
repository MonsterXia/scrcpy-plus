// SPDX-License-Identifier: MIT
import Foundation

enum CameraFormat {
    static let deviceID = UUID(uuidString: "1BCE0A14-7A13-4A20-9747-E9EA6F0DE0B7")!
    static let name = "Scrcpy Plus Camera"
    static let width = 640
    static let height = 360
    static let fps = 15
    static let frameTimeoutMs = 800
    static let hostID = "com.monsterxia.scrcpyplus.camera"
    static let extensionID = hostID + ".extension"
}
