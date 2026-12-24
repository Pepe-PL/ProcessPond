// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "ProcessPond",
    platforms: [.macOS("14.2")], // the first version that can measure the sound without recording the screen
    targets: [
        // Reading and sorting processes, measuring sound: no windows, so it can be tested.
        .target(name: "PondCore"),
        // The app: the wallpaper window, the menu bar icon and the settings.
        .executableTarget(name: "ProcessPond", dependencies: ["PondCore"]),
        .testTarget(name: "PondCoreTests", dependencies: ["PondCore"]),
    ]
)
