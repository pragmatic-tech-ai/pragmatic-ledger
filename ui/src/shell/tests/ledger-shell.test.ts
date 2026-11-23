import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ServiceProvider, type Application } from '@pragmatic-tech-ai/mural/runtime'
import { AppSession, AppSessionService, type IPageReloader } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { LedgerBoot, type ILedgerApplicationLoader } from '../../boot/ledger-boot.js'
import { LedgerShellConfig } from '../../boot/ledger-shell-config.js'
import { LedgerSignInHost } from '../../boot/ledger-sign-in-host.js'
import { AuditPageViewModel } from '../../sections/audit/audit-page-view-model.js'
import { ClientDetailPageViewModel } from '../../sections/clients/client-detail-page-view-model.js'
import { ClientsPageViewModel } from '../../sections/clients/clients-page-view-model.js'
import { PlansPageViewModel } from '../../sections/plans/plans-page-view-model.js'
import { FakeLedgerServer, Samples, TestPageHost, Tick } from '../../tests/ledger-test-fixtures.js'
import { LedgerSection } from '../ledger-section.js'
import { LedgerShellService } from '../ledger-shell-service.js'
import { PageState } from '../page-view-model.js'

class CountingReloader implements IPageReloader
{
    public Count = 0

    public Reload(): void
    {
        this.Count++
    }
}

// A ledger whose every list is empty, plus one client.
class ShellFixture
{
    public readonly Server = new FakeLedgerServer()
        .Ok('GET', '/api/ledger/clients', { Clients: [] })
        .Ok('GET', '/api/ledger/plans', { Plans: [] })
        .Ok('GET', '/api/ledger/audit', { Entries: [] })
        .Ok('GET', '/api/ledger/clients/acme', Samples.Detail())
        .Ok('GET', '/api/ledger/settings', { CentralIssuer: 'https://login.example/realms/central' })
    public readonly Client = new TestPageHost(this.Server).Client
    public readonly Shell = new LedgerShellService(new ServiceProvider())
}

describe('LedgerShellService', () =>
{
    it('lists the sections in order, none active before Start', () =>
    {
        const fx = new ShellFixture()
        assert.deepEqual(fx.Shell.Sections.ToArray().map(s => s.Label), ['Clients', 'People', 'Plans', 'Entitlements', 'Campaigns', 'Audit'])
        assert.equal(fx.Shell.Current, undefined)
        assert.equal(fx.Shell.ActiveSection, undefined)
        assert.throws(() => fx.Shell.Client)
    })

    it('Start opens Clients and loads it', async () =>
    {
        const fx = new ShellFixture()
        await fx.Shell.Start(fx.Client)
        assert.ok(fx.Shell.Current instanceof ClientsPageViewModel)
        assert.equal(fx.Shell.Current.State, PageState.Empty)
        assert.equal(fx.Shell.ActiveSection, LedgerSection.Clients)
        assert.equal(fx.Shell.Sections.Get(0)?.IsSelected, true)
    })

    it('a section item\'s Select switches the page and the selection, raising Current', async () =>
    {
        const fx = new ShellFixture()
        await fx.Shell.Start(fx.Client)
        let raised = 0
        fx.Shell.PropertyChanged('Current').subscribe(() => { raised++ })
        fx.Shell.Sections.ToArray().find(s => s.Section === LedgerSection.Audit)?.SelectCommand.Execute()
        await Tick.Settle()
        assert.ok(fx.Shell.Current instanceof AuditPageViewModel)
        assert.equal(fx.Shell.ActiveSection, LedgerSection.Audit)
        assert.equal(fx.Shell.Sections.Get(0)?.IsSelected, false)
        assert.equal(raised, 1)
    })

    it('Present stacks a detail over the list; Back returns and reloads the list', async () =>
    {
        const fx = new ShellFixture()
        await fx.Shell.Start(fx.Client)
        const list = fx.Shell.Current
        fx.Shell.Present(new ClientDetailPageViewModel(fx.Shell, 'acme'))
        await Tick.Settle()
        assert.ok(fx.Shell.Current instanceof ClientDetailPageViewModel)
        assert.equal(fx.Shell.Current.State, PageState.Populated)
        const before = fx.Server.Requests.filter(r => r.Path === '/api/ledger/clients').length
        fx.Shell.Back()
        await Tick.Settle()
        assert.equal(fx.Shell.Current, list)
        assert.equal(fx.Server.Requests.filter(r => r.Path === '/api/ledger/clients').length, before + 1)
        fx.Shell.Back()
        assert.equal(fx.Shell.Current, list)
    })

    it('selecting a section drops the stack', async () =>
    {
        const fx = new ShellFixture()
        await fx.Shell.Start(fx.Client)
        fx.Shell.Present(new ClientDetailPageViewModel(fx.Shell, 'acme'))
        await fx.Shell.Select(LedgerSection.Plans)
        assert.ok(fx.Shell.Current instanceof PlansPageViewModel)
        fx.Shell.Back()
        assert.ok(fx.Shell.Current instanceof PlansPageViewModel)
    })
})

// A loader over plain service providers instead of compiled applications.
class FakeLoader implements ILedgerApplicationLoader
{
    public readonly Mounted: Application[] = []
    public readonly Shell = FakeLoader.App(p =>
    {
        p.register(AppSessionService.Key, q => new AppSessionService(q))
        p.register(LedgerShellService.Key, q => new LedgerShellService(q))
    })
    public readonly SignIn = FakeLoader.App(p => p.register(LedgerSignInHost.Key, q => new LedgerSignInHost(q)))

    public async LoadSignIn(): Promise<Application>
    {
        return this.SignIn
    }

    public async LoadShell(): Promise<Application>
    {
        return this.Shell
    }

    public Mount(app: Application): void
    {
        this.Mounted.push(app)
    }

    private static App(register: (provider: ServiceProvider) => void): Application
    {
        const provider = new ServiceProvider()
        register(provider)
        return { Services: provider } as unknown as Application
    }
}

describe('LedgerBoot', () =>
{
    it('the configuration signs in by OIDC only, so a signed-out visitor is redirected', () =>
    {
        assert.equal(LedgerShellConfig.Config.ProductName, 'Pragmatic Ledger')
        assert.equal(LedgerShellConfig.Config.RedirectsWhenSignedOut, true)
        assert.equal(LedgerShellConfig.Config.Paths.OidcBegin, '/auth/oidc/begin')
    })

    it('names the signed-out page the realm returns a signed-out browser to, where sign-in is shown instead of a redirect', () =>
    {
        assert.equal(LedgerShellConfig.Config.Paths.SignedOut, '/signed-out')
        assert.equal(LedgerShellConfig.Config.Paths.Logout, '/api/logout')
        assert.equal(LedgerShellConfig.Config.IsSignedOutPage('/signed-out'), true)
        assert.equal(LedgerShellConfig.Config.IsSignedOutPage('/'), false)
    })

    it('hides Change password: staff sign in by OIDC only and the ledger offers no own-password change', () =>
    {
        assert.equal(LedgerShellConfig.Config.ChangesPassword, false)
        assert.equal(LedgerShellConfig.Config.HidesUnofferedActions, true)
    })

    it('StartShell binds the session and opens Clients; a 401 then expires the session', async () =>
    {
        const fx = new ShellFixture()
        const loader = new FakeLoader()
        const reloader = new CountingReloader()
        const boot = new LedgerBoot(fx.Client, loader, reloader)
        const app = await boot.LoadShell()
        const session = AppSession.FromWire({ subject: 's1', claims: { email: ['ann@pragmatic.test'], app_roles: ['staff'] } }, LedgerShellConfig.Config)
        await boot.StartShell(app, session)
        boot.Mount(app)
        const sessionService = app.Services.getRequired(AppSessionService.Key)
        assert.equal(sessionService.Email, 'ann@pragmatic.test')
        assert.equal(sessionService.ProductName, 'Pragmatic Ledger')
        const shell = app.Services.getRequired(LedgerShellService.Key)
        assert.ok(shell.Current instanceof ClientsPageViewModel)
        assert.deepEqual(loader.Mounted, [app])
        fx.Server.Fail('GET', '/api/ledger/audit', 401, 'Session expired')
        await shell.Select(LedgerSection.Audit)
        assert.equal(reloader.Count, 1)
    })

    it('ShowSignInError puts the reason on the sign-in page', async () =>
    {
        const loader = new FakeLoader()
        const boot = new LedgerBoot(new ShellFixture().Client, loader, new CountingReloader())
        const app = await boot.LoadSignIn()
        boot.ShowSignInError(app, "Can't reach Pragmatic Ledger: offline")
        assert.equal(app.Services.getRequired(LedgerSignInHost.Key).Page.ErrorText, "Can't reach Pragmatic Ledger: offline")
    })
})
