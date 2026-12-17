import SwiftUI

@main
struct QuantignusApp: App {
    @StateObject private var store = Store()
    @StateObject private var account = Account()
    @Environment(\.scenePhase) private var phase

    init() {
        let nav = UINavigationBarAppearance()
        nav.configureWithOpaqueBackground()
        nav.backgroundColor = UIColor(Q.bg)
        nav.shadowColor = .clear
        nav.titleTextAttributes = [.foregroundColor: UIColor(Q.ink)]
        nav.largeTitleTextAttributes = [.foregroundColor: UIColor(Q.ink)]
        UINavigationBar.appearance().standardAppearance = nav
        UINavigationBar.appearance().scrollEdgeAppearance = nav
        let tab = UITabBarAppearance()
        tab.configureWithOpaqueBackground()
        tab.backgroundColor = UIColor(Q.card)
        UITabBar.appearance().standardAppearance = tab
        UITabBar.appearance().scrollEdgeAppearance = tab
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .environmentObject(account)
                .preferredColorScheme(.dark)
                .tint(Q.acc)
                .task { await store.load() }
                .onChange(of: phase) { _, p in
                    if p == .active { Task { await account.refreshIfNeeded(); await store.pollLive() } }
                }
                .onChange(of: account.plan) { _, _ in store.realtimeAllowed = account.can("rt") }
        }
    }
}

struct RootView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var account: Account
    @State private var tab = ProcessInfo.processInfo.environment["QG_TAB"] ?? "market"

    var body: some View {
        TabView(selection: $tab) {
            MarketView().tabItem { Label("Market", systemImage: "chart.line.uptrend.xyaxis") }.tag("market")
            PreMarketView().tabItem { Label("Pre-market", systemImage: "sunrise") }.tag("pre")
            SignalsView().tabItem { Label("Signals", systemImage: "scope") }.tag("signals")
            MacroView().tabItem { Label("Macro", systemImage: "globe") }.tag("macro")
            AccountView().tabItem { Label("Account", systemImage: "person.crop.circle") }.tag("account")
        }
        .onAppear { store.realtimeAllowed = account.can("rt") }
    }
}
