import Foundation

@main
struct Check {
    static func main() throws {
        let url = URL(fileURLWithPath: CommandLine.arguments[1])
        let cards = Catalog.read(from: url)
        precondition(cards.count == 1)
        let card = cards[0]
        precondition(card.title == "Notes" && card.store == "notes" && card.metric == "3")
        precondition(card.list == ["café", "東京"] && card.families == ["small", "medium"])
        precondition(card.link?.absoluteString == "slop-widget://open/a13716d42c410d0165b6e481c26403bca23147cd2fec1f5329b903e60098a529")
        precondition(Catalog.read(from: nil).isEmpty)
        let copy = url.deletingLastPathComponent().appendingPathComponent("published.json")
        var reloads = 0
        try replaceCatalog(Data(contentsOf: url), at: copy) {
            precondition(Catalog.read(from: copy).first?.metric == "3")
            reloads += 1
        }
        try replaceCatalog(Data("[]".utf8), at: copy) {
            precondition(Catalog.read(from: copy).isEmpty)
            reloads += 1
        }
        do {
            try replaceCatalog(Data(), at: copy.appendingPathComponent("invalid")) { reloads += 1 }
            preconditionFailure("a file cannot be the parent of the target")
        } catch {
            precondition(reloads == 2)
        }
        print("Swift decoded the scene catalog and generated the expected Notes URL")
    }
}
