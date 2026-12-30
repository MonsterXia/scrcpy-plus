// SPDX-License-Identifier: MIT
import CoreMediaIO
import Foundation

let camera = try CameraProvider(queue: DispatchQueue(label: CameraFormat.extensionID))
CMIOExtensionProvider.startService(provider: camera.provider)
dispatchMain()
