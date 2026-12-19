import Foundation
import WidgetKit

// Request a fresh timeline only after the new bytes are visible to readers.
func replaceCatalog(_ data: Data, at url: URL, reload: () -> Void) throws {
    try data.write(to: url, options: .atomic)
    reload()
}

// Called synchronously by Addon.c in the containing application.
@_cdecl("slop_publish")
public func publish(_ bytes: UnsafeRawPointer, _ length: Int) -> Int32 {
    guard let file = Catalog.file else { return 0 }
    do {
        try replaceCatalog(Data(bytes: bytes, count: length), at: file) {
            WidgetCenter.shared.reloadTimelines(ofKind: Catalog.kind)
        }
        return 1
    } catch {
        return 0
    }
}
