import { AppShellConfig, SignInMethod } from '@pragmatic-tech-ai/pragmatic-app-shell'

// What the ledger's staff UI tells the shell about itself: its product name,
// and that staff sign in by OIDC only (a signed-out visitor goes straight to
// the identity provider), so the header hides Change password (the ledger has
// no own passwords). The host routes keep the app-host defaults
// (/auth/oidc/begin, /api/session, /api/logout). Logout ends the realm's
// single sign-on session too: the host answers the realm's end-session
// endpoint, and the realm returns the browser to SignedOutPath (the server's
// LedgerApplication.SignedOutPath), where the boot shows the sign-in page
// instead of sending the browser straight back to the realm.
export class LedgerShellConfig
{
    public static readonly ProductName = 'Pragmatic Ledger'
    public static readonly SignedOutPath = '/signed-out'
    // The application role that resolves agent approvals (the server's LedgerComponent.StaffRole, its automation
    // Resolver): only a session holding it sees the pending badge or opens an approval link's detail. The browser
    // only shapes the page by it; the server stays the gate.
    public static readonly ResolverRole = 'staff'

    public static readonly Config = new AppShellConfig({
        ProductName: LedgerShellConfig.ProductName,
        SignInMethods: [SignInMethod.Oidc],
        Paths: { SignedOut: LedgerShellConfig.SignedOutPath },
        HideUnofferedActions: true,
    })
}
