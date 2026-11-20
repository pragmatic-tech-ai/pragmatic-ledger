import { AppShellConfig, SignInMethod } from '@pragmatic-tech-ai/pragmatic-app-shell'

// What the ledger's staff UI tells the shell about itself: its product name,
// and that staff sign in by OIDC only (a signed-out visitor goes straight to
// the identity provider), so the header hides Change password (the ledger has
// no own passwords). The host routes keep the app-host defaults
// (/auth/oidc/begin, /api/session, /api/logout).
export class LedgerShellConfig
{
    public static readonly ProductName = 'Pragmatic Ledger'

    public static readonly Config = new AppShellConfig({
        ProductName: LedgerShellConfig.ProductName,
        SignInMethods: [SignInMethod.Oidc],
        HideUnofferedActions: true,
    })
}
