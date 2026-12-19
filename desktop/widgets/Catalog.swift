import Foundation

struct Card: Codable, Identifiable {
    let id: String
    let store: String
    let title: String
    let heading: String?
    let metric: String?
    let list: [String]
    let label: String?
    let families: [String]

    var link: URL? {
        URL(string: "slop-widget://open/" + id)
    }
}

enum Catalog {
    static let kind = "SlopSummary"

    static var file: URL? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "SlopWidgetGroup") as? String,
              let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
        else { return nil }
        return directory.appendingPathComponent("catalog.json")
    }

    static func read(from url: URL? = file) -> [Card] {
        guard let url, let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([Card].self, from: data)) ?? []
    }
}
