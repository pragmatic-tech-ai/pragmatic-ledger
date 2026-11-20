import type { Application } from '@pragmatic-tech-ai/mural/runtime'
import {
    AppSessionService,
    AppShellBoot,
    BrowserPage,
    BrowserShellMount,
    type AppSession,
    type BootOutcome,
    type IPageReloader,
    type IShellApplications,
} from '@pragmatic-tech-ai/pragmatic-app-shell'
import { LedgerApiClient } from '../api/ledger-api-client.js'
import { LedgerShellService } from '../shell/ledger-shell-service.js'
import { LedgerShellConfig } from './ledger-shell-config.js'
import { LedgerSignInHost } from './ledger-sign-in-host.js'

// Loads one of the two compiled applications (a dynamic import, so the
// sign-in page never loads the shell) and mounts it into the page.
export interface ILedgerApplicationLoader
{
    LoadSignIn(): Promise<Application>
    LoadShell(): Promise<Application>
    Mount(app: Application): void
}

// The browser's loader: imports the compiled .mu modules and mounts at the
// shell's Compact density into #app.
export class BrowserApplicationLoader implements ILedgerApplicationLoader
{
    public async LoadSignIn(): Promise<Application>
    {
        return (await import('../sign-in.mu.js')).app
    }

    public async LoadShell(): Promise<Application>
    {
        return (await import('../app.mu.js')).app
    }

    public Mount(app: Application): void
    {
        BrowserShellMount.Mount(app)
    }
}

// Boots the staff UI through the shell's AppShellBoot: probes the session;
// signed out, the browser goes straight to the identity provider (OIDC only);
// a failed probe shows the sign-in page saying why; signed in, the shell is
// loaded, its session service and navigation are started with the ledger's
// client, and it is mounted.
export class LedgerBoot implements IShellApplications<Application>
{
    public constructor(private readonly client: LedgerApiClient, private readonly loader: ILedgerApplicationLoader, private readonly reloader: IPageReloader)
    {
    }

    public static Run(): Promise<BootOutcome>
    {
        const client = new LedgerApiClient(LedgerShellConfig.Config)
        const page = new BrowserPage()
        return new AppShellBoot(client, new LedgerBoot(client, new BrowserApplicationLoader(), page), page).Run()
    }

    public LoadSignIn(): Promise<Application>
    {
        return this.loader.LoadSignIn()
    }

    public LoadShell(): Promise<Application>
    {
        return this.loader.LoadShell()
    }

    public ShowSignInError(app: Application, message: string): void
    {
        app.Services.getRequired(LedgerSignInHost.Key).Page.ShowError(message)
    }

    // Binds the session (so a 401 anywhere returns to sign-in) and opens the first section.
    public StartShell(app: Application, session: AppSession): Promise<void>
    {
        app.Services.getRequired(AppSessionService.Key).Initialize(this.client, session, this.reloader)
        return app.Services.getRequired(LedgerShellService.Key).Start(this.client)
    }

    public Mount(app: Application): void
    {
        this.loader.Mount(app)
    }
}
