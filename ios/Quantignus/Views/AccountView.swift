import SwiftUI

struct AccountView: View {
    @EnvironmentObject var account: Account
    @Environment(\.openURL) private var openURL
    @State private var email = ""
    @State private var code = ""
    @State private var sent = false
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    if account.session != nil { signedIn } else { signIn }
                    plans
                    VStack(spacing: 10) {
                        link("Pricing and plans", "/#pricing")
                        link("Open the web app", "/app")
                        Button { openURL(URL(string: "https://t.me/Radartikbot")!) } label: { row("Telegram alerts bot", "paperplane") }
                    }
                    .card()
                    Text("Quantignus shows statistical indicators for information only. It is not investment advice.")
                        .font(.caption2).foregroundStyle(Q.muted).multilineTextAlignment(.center)
                    Text("Version " + (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "")).font(.caption2).foregroundStyle(Q.muted)
                }
                .padding(16)
            }
            .background(Q.bg)
            .navigationTitle("Account").navigationBarTitleDisplayMode(.inline)
        }
    }

    var signIn: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) { LogoMark(size: 30); Text(sent ? "Check your email" : "Sign in").font(.title3.bold()) }
            Text(sent ? "We sent a 6-digit code to \(email)." : "Free account. We'll email you a code, no password needed.")
                .font(.footnote).foregroundStyle(Q.muted)
            if !sent {
                TextField("you@email.com", text: $email).keyboardType(.emailAddress).textContentType(.emailAddress)
                    .textInputAutocapitalization(.never).autocorrectionDisabled().field()
                primary("Email me a code") {
                    try await account.sendCode(email.trimmingCharacters(in: .whitespaces).lowercased()); sent = true
                }
                .disabled(!email.contains("@"))
            } else {
                TextField("123456", text: $code).keyboardType(.numberPad).textContentType(.oneTimeCode)
                    .font(.system(.title2, design: .monospaced)).multilineTextAlignment(.center).field()
                    .onChange(of: code) { _, v in code = String(v.filter(\.isNumber).prefix(6)) }
                primary("Sign in") { try await account.verify(email.trimmingCharacters(in: .whitespaces).lowercased(), code: code) }
                    .disabled(code.count != 6)
                Button("Use a different email") { sent = false; code = "" }.font(.footnote)
            }
            if let error { Text(error).font(.footnote).foregroundStyle(Q.dn) }
        }
        .card(highlight: true)
    }

    var signedIn: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(account.email ?? "").font(.headline)
                    Text(Account.planName(account.plan) + " plan").font(.subheadline).foregroundStyle(Q.acc)
                }
                Spacer()
                if account.isAdmin { Pill(text: "Admin", color: Q.amber) }
            }
            if account.isAdmin {
                Text("View the app as").font(.caption).foregroundStyle(Q.muted)
                Picker("", selection: Binding(get: { account.preview ?? "elite" }, set: { account.preview = $0 })) {
                    Text("Free").tag("gratis"); Text("Pro").tag("pro"); Text("Elite").tag("elite")
                }
                .pickerStyle(.segmented)
            }
            Button(role: .destructive) { Task { await account.signOut() } } label: { Text("Sign out").font(.footnote) }
        }
        .card(highlight: true)
    }

    var plans: some View {
        let l = account.limits
        return VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Your plan includes")
            item(l.top >= 1000 ? "Every US-listed stock and ~600 cryptocurrencies" : "Top \(l.top) stocks and cryptos by market cap")
            item("\(l.alerts) Telegram alerts")
            item("Watchlist of \(l.watch)")
            item("Per-second crypto prices", on: account.can("rt"))
            if account.plan != "elite" {
                Button { openURL(URL(string: Account.site + "/#pricing")!) } label: {
                    Text(account.plan == "pro" ? "Upgrade to Elite" : "See Pro and Elite").font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity).padding(.vertical, 12).foregroundStyle(Q.acc)
                        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Q.acc.opacity(0.5)))
                }
                .padding(.top, 4)
            }
        }
        .card()
    }

    func item(_ t: String, on: Bool = true) -> some View {
        HStack(spacing: 8) {
            Image(systemName: on ? "checkmark" : "lock.fill").font(.caption.bold()).foregroundStyle(on ? Q.acc : Q.muted)
            Text(t).font(.footnote).foregroundStyle(on ? Q.ink : Q.muted)
        }
    }
    func link(_ t: String, _ p: String) -> some View {
        Button { openURL(URL(string: Account.site + p)!) } label: { row(t, "arrow.up.right.square") }
    }
    func row(_ t: String, _ icon: String) -> some View {
        HStack { Text(t).foregroundStyle(Q.ink); Spacer(); Image(systemName: icon).foregroundStyle(Q.muted) }.font(.subheadline).padding(.vertical, 4)
    }
    func primary(_ title: String, _ action: @escaping () async throws -> Void) -> some View {
        Button {
            busy = true; error = nil
            Task { do { try await action() } catch { self.error = error.localizedDescription }; busy = false }
        } label: {
            ZStack { if busy { ProgressView().tint(Q.bg) } else { Text(title).font(.subheadline.weight(.semibold)) } }
                .frame(maxWidth: .infinity).padding(.vertical, 13).foregroundStyle(Q.bg)
                .background(Q.grad, in: RoundedRectangle(cornerRadius: 12))
        }
        .disabled(busy)
    }
}

extension View {
    func field() -> some View {
        padding(.horizontal, 14).frame(height: 48).background(Q.sub, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Q.line))
    }
}
