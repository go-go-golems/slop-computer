// 02-wkwebview-localhost-probe.swift: does WKWebView (the macOS
// webview behind Tauri and Wails) reach slop's *.localhost names?
//
// Usage (server started separately on PORT):
//   swift 02-wkwebview-localhost-probe.swift 18399
import AppKit
import WebKit

let port = CommandLine.arguments.last ?? "18399"
let urls = [
  "http://slop.localhost:\(port)/readyz",
  "http://apps.localhost:\(port)/",
  "http://s0123456789abcdef0123.sbx.localhost:\(port)/",
]

final class Probe: NSObject, WKNavigationDelegate {
  let view = WKWebView(frame: .zero)
  var queue: [String]
  init(_ q: [String]) { queue = q; super.init(); view.navigationDelegate = self }
  func next() {
    guard !queue.isEmpty else { exit(0) }
    let u = queue.removeFirst()
    print("LOAD", u)
    view.load(URLRequest(url: URL(string: u)!))
  }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
    w.evaluateJavaScript("document.body.innerText.slice(0,60)") { r, _ in
      print("  ok:", r ?? "")
      self.next()
    }
  }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!,
               withError e: Error) {
    print("  error:", e.localizedDescription)
    next()
  }
}

let app = NSApplication.shared
let probe = Probe(urls)
DispatchQueue.main.asyncAfter(deadline: .now() + 20) { print("timeout"); exit(1) }
probe.next()
app.run()
