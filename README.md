# VibeLife iOS Project Preparation (**UNVERIFIED**)

Status: **UNVERIFIED / BLOCKED** in this Linux sandbox (`xcodebuild` and `swiftc` unavailable). Do not treat these files as a passing iOS build until compiled and tested in Xcode on macOS.

## Included Files
- `VibeApp.swift` — SwiftUI `WKWebView` wrapper preserving strict main-frame origin checks, external URL routing, and camera/microphone permission origin checks.
- `Info.plist` — `com.vibe.social`, version `1.1.0`, build `2`, camera/mic/photo/photo-add usage descriptions, orientations, and `LaunchScreen`.
- `VibeApp.entitlements` — Associated Domains entry (`applinks:vibelife-life.sibusisozungou.workers.dev`).
- `LaunchScreen.storyboard` — Dark `#080E1A` launch screen matching the app theme.
- `project.yml` — XcodeGen specification (no fabricated `.xcodeproj` UUIDs, no invented Team IDs, certificates, or provisioning profiles).

## Generating & Signing on macOS
1. Install Xcode and XcodeGen (`brew install xcodegen`).
2. Run:
   ```bash
   cd mobile/ios
   xcodegen generate
   open VibeLife.xcodeproj
   ```
3. In Xcode > **Signing & Capabilities**, select your real Apple Developer Team (Automatic Signing or your provisioning profile).
4. Before enabling Universal Links in production, host a valid `/.well-known/apple-app-site-association` JSON file (containing your real `<TEAM_ID>.com.vibe.social`) over HTTPS at `https://vibelife-life.sibusisozungou.workers.dev`.
5. No custom URL scheme (`CFBundleURLTypes`) is defined to avoid hijacking/unneeded attack surface; Associated Domains handles verified HTTPS links.

## Recommended Follow-Up Native Enhancements (Post-Xcode Validation)
- Add `webViewWebContentProcessDidTerminate` crash recovery.
- Add offline / navigation failure overlay matching Android `MainActivity.kt`.
- Add `WKScriptMessageHandler` media-state bridge equivalent to Android `WebMessageListener` (for `AVAudioSession` / idle-timer parity).
- Test WebRTC camera, microphone, background/foreground, and OAuth flows on a real iPhone.
