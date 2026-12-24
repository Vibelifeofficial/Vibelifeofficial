import SwiftUI
import UIKit
import WebKit

@main
struct VibeApp: App {
    var body: some Scene {
        WindowGroup {
            VibeWebView()
                .ignoresSafeArea(.container, edges: .bottom)
                .preferredColorScheme(.dark)
        }
    }
}

struct VibeWebView: UIViewRepresentable {
    private static let allowedHost = "vibelife-life.sibusisozungou.workers.dev"
    private let vibeURL = URL(
        string: "https://vibelife-life.sibusisozungou.workers.dev/app"
    )!

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.uiDelegate = context.coordinator
        webView.navigationDelegate = context.coordinator
        webView.backgroundColor = UIColor(red: 8/255, green: 14/255, blue: 26/255, alpha: 1)
        webView.scrollView.bounces = false
        webView.load(URLRequest(url: vibeURL))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    private static func isAllowedInternalURL(_ url: URL?) -> Bool {
        guard let url = url,
              let scheme = url.scheme?.lowercased(),
              scheme == "https",
              let host = url.host?.lowercased(),
              host == allowedHost,
              url.user == nil,
              url.password == nil else {
            return false
        }
        if let port = url.port, port != 443 {
            return false
        }
        return true
    }

    private static func isSafeExternalURL(_ url: URL?) -> Bool {
        guard let url = url, let scheme = url.scheme?.lowercased() else {
            return false
        }
        return scheme == "https" || scheme == "mailto" || scheme == "tel"
    }

    private static func openExternally(_ url: URL) {
        DispatchQueue.main.async {
            if UIApplication.shared.canOpenURL(url) {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
        }
    }

    final class Coordinator: NSObject, WKUIDelegate, WKNavigationDelegate {
        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.cancel)
                return
            }

            if VibeWebView.isAllowedInternalURL(url) {
                decisionHandler(.allow)
                return
            }

            // Allow about:blank subframes only when needed internally; block untrusted top-level origins
            if navigationAction.targetFrame?.isMainFrame == false && url.absoluteString == "about:blank" {
                decisionHandler(.allow)
                return
            }

            if navigationAction.targetFrame?.isMainFrame == true && VibeWebView.isSafeExternalURL(url) {
                VibeWebView.openExternally(url)
            }
            decisionHandler(.cancel)
        }

        func webView(
            _ webView: WKWebView,
            requestMediaCapturePermissionFor origin: WKSecurityOrigin,
            initiatedByFrame frame: WKFrameInfo,
            type: WKMediaCaptureType,
            decisionHandler: @escaping (WKPermissionDecision) -> Void
        ) {
            let isTrustedOrigin =
                frame.isMainFrame &&
                origin.protocol.lowercased() == "https" &&
                origin.host.lowercased() == VibeWebView.allowedHost &&
                (origin.port == 0 || origin.port == 443)
            decisionHandler(isTrustedOrigin ? .grant : .deny)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            guard navigationAction.targetFrame == nil,
                  let url = navigationAction.request.url else {
                return nil
            }

            if VibeWebView.isAllowedInternalURL(url) {
                webView.load(navigationAction.request)
            } else if VibeWebView.isSafeExternalURL(url) {
                VibeWebView.openExternally(url)
            }
            return nil
        }
    }
}
