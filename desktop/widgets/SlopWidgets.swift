import AppIntents
import SwiftUI
import WidgetKit

struct Selection: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Slop summary"
    static var defaultQuery = Summaries()
    let id: String
    let name: String

    init(_ card: Card) {
        id = card.id
        name = "\(card.title) (\(card.store))"
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)")
    }
}

struct Summaries: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [Selection] {
        let cards = Catalog.read()
        return identifiers.compactMap { id in cards.first { $0.id == id }.map(Selection.init) }
    }

    func suggestedEntities() async throws -> [Selection] {
        Catalog.read().map(Selection.init).sorted { $0.name < $1.name }
    }
}

struct ChooseSummary: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Choose a Slop summary"

    @Parameter(title: "Summary")
    var summary: Selection?
}

struct Entry: TimelineEntry {
    let date = Date()
    let card: Card?
}

struct Provider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> Entry {
        Entry(card: Card(id: "preview", store: "notes", title: "Desktop Notes",
                         heading: "Unread notes", metric: "3", list: [],
                         label: "Open Notes", families: ["small", "medium"]))
    }

    func entry(_ configuration: ChooseSummary) -> Entry {
        let id = configuration.summary?.id
        return Entry(card: Catalog.read().first { $0.id == id })
    }

    func snapshot(for configuration: ChooseSummary, in context: Context) async -> Entry {
        context.isPreview ? placeholder(in: context) : entry(configuration)
    }

    func timeline(for configuration: ChooseSummary, in context: Context) async -> Timeline<Entry> {
        Timeline(entries: [entry(configuration)], policy: .never)
    }
}

struct SummaryView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let card = entry.card {
                Label(card.title, systemImage: "square.grid.2x2.fill")
                    .font(.caption.bold()).foregroundStyle(.secondary)
                if card.families.contains(family == .systemSmall ? "small" : "medium") {
                    if let heading = card.heading { Text(verbatim: heading).font(.headline) }
                    HStack(alignment: .top) {
                        if let metric = card.metric {
                            Text(verbatim: metric).font(.largeTitle.bold()).monospacedDigit()
                                .minimumScaleFactor(0.5)
                        }
                        if family == .systemMedium || card.metric == nil {
                            VStack(alignment: .leading) {
                                ForEach(card.list.indices, id: \.self) { i in
                                    Text(verbatim: card.list[i]).font(.caption)
                                }
                            }
                        }
                    }
                    Spacer(minLength: 0)
                    if let label = card.label {
                        Label(label, systemImage: "arrow.up.right").font(.caption).foregroundStyle(.tint)
                    }
                } else {
                    Text("Choose the other widget size.").lineLimit(nil)
                }
            } else {
                Text("Slop").font(.headline)
                Text("Run Slop Desktop, then edit this widget to choose a summary.")
                    .font(.caption).lineLimit(nil)
            }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(.background, for: .widget)
        .privacySensitive()
        .widgetURL(entry.card?.link)
    }
}

@main
struct SlopWidgets: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: Catalog.kind, intent: ChooseSummary.self, provider: Provider()) {
            SummaryView(entry: $0)
        }
        .configurationDisplayName("Slop")
        .description("Choose a summary from an installed Slop app.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
