import type { Application } from '@pragmatic-tech-ai/mural/runtime'
import {
    AppSessionService,
    AppShellBoot,
    BrowserPage,
    BrowserShellMount,
    type AppSession,
    type AppSessionClient,
    type BootOutcome,
    type DeepLink,
    type IPageNavigator,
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

// What the browser page offers the boot: reloads, leaves for a URL (Log out goes
// to the realm's end-session endpoint this way), and its path and query (the
// signed-out page and the host's sign-in failure marker are read from them).
export interface ILedgerPage extends IPageReloader, IPageNavigator
{
    readonly Path: string
    readonly Query: string
}

// The real page: BrowserPage plus the location's path and query.
export class LedgerBrowserPage extends BrowserPage implements ILedgerPage
{
    public get Path(): string
    {
        return window.location.pathname
    }

    public get Query(): string
    {
        return window.location.search
    }
}

// Boots the staff UI through the shell's AppShellBoot: probes the session;
// signed out, the browser goes straight to the identity provider (OIDC only);
// a failed probe shows the sign-in page saying why; at /signed-out (where the
// realm returns the browser after Log out) the sign-in page shows without a
// probe or a redirect; signed in, the shell is loaded, its session service and
// navigation are started with the ledger's client, and it is mounted. The
// shell's Log out leaves for the realm's end-session through this page.
export class LedgerBoot implements IShellApplications<Application>
{
    public constructor(private readonly client: LedgerApiClient, private readonly loader: ILedgerApplicationLoader, private readonly page: ILedgerPage)
    {
    }

    public static Run(): Promise<BootOutcome>
    {
        return new LedgerBoot(new LedgerApiClient(LedgerShellConfig.Config), new BrowserApplicationLoader(), new LedgerBrowserPage()).Start()
    }

    public Start(): Promise<BootOutcome>
    {
        return new AppShellBoot(this.client, this, this.page, this.page.Query, this.page.Path).Run()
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

    // Binds the session (so a 401 anywhere returns to sign-in) and starts the shell with it and the page's approval
    // link (`?approval=<id>`, validated by the shell's DeepLink): a staff resolver lands on that approval.
    public StartShell(app: Application, session: AppSession, _client?: AppSessionClient, deepLink?: DeepLink): Promise<void>
    {
        app.Services.getRequired(AppSessionService.Key).Initialize(this.client, session, this.page, this.page)
        return app.Services.getRequired(LedgerShellService.Key).Start(this.client, session, deepLink)
    }

    public Mount(app: Application): void
    {
        this.loader.Mount(app)
    }
}
