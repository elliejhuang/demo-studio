// swift-tools-version:5.8
import PackageDescription

let package = Package(
    name: "DemoRecorder",
    platforms: [.macOS(.v13)],
    products: [
        .executable(name: "demo-recorder", targets: ["DemoRecorder"]),
    ],
    targets: [
        .executableTarget(
            name: "DemoRecorder",
            path: "Sources/DemoRecorder",
            linkerSettings: [
                .linkedFramework("ScreenCaptureKit"),
                .linkedFramework("AVFoundation"),
                .linkedFramework("CoreMedia"),
                .linkedFramework("AppKit"),
            ]
        ),
    ]
)
