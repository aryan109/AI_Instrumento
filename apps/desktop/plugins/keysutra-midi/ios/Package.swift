// swift-tools-version:5.3
import PackageDescription

let package = Package(
  name: "tauri-plugin-keysutra-midi",
  platforms: [
    .macOS(.v10_13),
    .iOS(.v14),
  ],
  products: [
    .library(name: "tauri-plugin-keysutra-midi", type: .static, targets: ["tauri-plugin-keysutra-midi"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "tauri-plugin-keysutra-midi",
      dependencies: [.byName(name: "Tauri")],
      path: "Sources")
  ]
)
