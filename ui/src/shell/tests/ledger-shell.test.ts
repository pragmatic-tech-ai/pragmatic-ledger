import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ServiceProvider, type Application } from '@pragmatic-tech-ai/mural/runtime'
import { AppSession, AppSessionService, BootOutcome, DeepLink } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { LedgerApiClient } from '../../api/ledger-api-client.js'
import { LedgerBoot, type ILedgerApplicationLoader, type ILedgerPage } from '../../boot/ledger-boot.js'
import { LedgerShellConfig } from '../../boot/ledger-shell-config.js'
import { LedgerSignInHost } from '../../boot/ledger-sign-in-host.js'
import { ApprovalDetailPageViewModel } from '../../sections/approvals/approval-detail-page-view-model.js'
import { ApprovalsPageViewModel } from '../../sections/approvals/approvals-page-view-model.js'
import { AuditPageViewModel } from '../../sections/audit/audit-page-view-model.js'
import { ClientDetailPageViewModel } from '../../sections/clients/client-detail-page-view-model.js'
import { ClientsPageViewModel } from '../../sections/clients/clients-page-view-model.js'
import { PlansPageViewModel } from '../../sections/plans/plans-page-view-model.js'
import { FakeLedgerServer, ManualPoll, ManualVisibility, Samples, TestPageHost, Tick } from '../../tests/ledger-test-fixtures.js'
import { LedgerSection } from '../ledger-section.js'
import { LedgerShellService } from '../ledger-shell-service.js'
import { PageState } from '../page-view-model.js'

// The browser page: counts reloads, records where it was sent, and sits at Path?Query.
class FakePage implements ILedgerPage
{
    public Count = 0
    public readonly Visited: string[] = []

    public constructor(public readonly Path: string = '/', public readonly Query: string = '')
    {
    }

    public Reload(): void
    {
        this.Count++
    }

    public Assign(url: string): void
    {
        this.Visited.push(url)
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
    /** The client as the browser boot builds it: the ledger's own shell configuration (its signed-out page included). */
    public readonly BootClient = new LedgerApiClient(LedgerShellConfig.Config, this.Server.Fetch)
    public readonly Poll = new ManualPoll()
    public readonly Visibility = new ManualVisibility()
    public readonly Shell = new LedgerShellService(new ServiceProvider(), this.Poll.Start, this.Visibility)

    public static readonly PendingPath = '/api/automation/approvals?status=pending'

    public static Staff(): AppSession
    {
        return AppSession.FromWire({ subject: 's1', claims: { email: ['ann@pragmatic.test'], app_roles: ['staff'] } }, LedgerShellConfig.Config)
    }

    /** Signed in, without the ledger's staff role: not a resolver. */
    public static Outsider(): AppSession
    {
        return AppSession.FromWire({ subject: 's2', claims: { email: ['bob@pragmatic.test'], app_roles: [] } }, LedgerShellConfig.Config)
    }

    public static Approval(id: string, status: string = 'pending'): Record<string, unknown>
    {
        return { id, status, action: 'ledger.plan.upsert', method: 'POST', path: '/api/ledger/plans', preview: '{}', submittedAt: '2026-12-05T00:00:00.000Z', expiresAt: '2026-12-12T00:00:00.000Z' }
    }

    /** One approval `a` exists and is pending; every list answers it. */
    public WithApproval(): ShellFixture
    {
        this.Server
            .Ok('GET', ShellFixture.PendingPath, { approvals: [ShellFixture.Approval('a')] })
            .Ok('GET', '/api/automation/approvals', { approvals: [ShellFixture.Approval('a')] })
            .Ok('GET', '/api/automation/approvals/a', ShellFixture.Approval('a'))
        return this
    }

    public get AutomationRequests(): number
    {
        return this.Server.Requests.filter(r => r.Path.startsWith('/api/automation/')).length
    }
}

describe('LedgerShellService', () =>
{
    it('lists the sections in order, none active before Start', () =>
    {
        const fx = new ShellFixture()
        assert.deepEqual(fx.Shell.Sections.ToArray().map(s => s.Label), ['Clients', 'People', 'Plans', 'Entitlements', 'Campaigns', 'Approvals', 'Automation', 'Audit'])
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

    it('a staff resolver opening an approval link lands on that approval\'s detail, over the Approvals list', async () =>
    {
        const fx = new ShellFixture().WithApproval()
        await fx.Shell.Start(fx.Client, ShellFixture.Staff(), DeepLink.Of('?approval=a'))
        await Tick.Settle()
        assert.equal(fx.Shell.ActiveSection, LedgerSection.Approvals)
        assert.ok(fx.Shell.Current instanceof ApprovalDetailPageViewModel)
        assert.equal(fx.Shell.Current.ApprovalId, 'a')
        assert.equal(fx.Shell.Current.State, PageState.Populated)
        assert.equal(fx.Shell.Current.ActionLabel, 'ledger.plan.upsert')
        fx.Shell.Back()
        assert.ok(fx.Shell.Current instanceof ApprovalsPageViewModel, 'Back returns to the Approvals list')
        fx.Shell.dispose()
    })

    it('an approval link whose approval does not exist lands on the Approvals list with a not-found notice, not a blank page', async () =>
    {
        const fx = new ShellFixture().WithApproval()
        await fx.Shell.Start(fx.Client, ShellFixture.Staff(), DeepLink.Of('?approval=missing'))
        await Tick.Settle()
        assert.ok(fx.Shell.Current instanceof ApprovalsPageViewModel)
        assert.equal(fx.Shell.ActiveSection, LedgerSection.Approvals)
        assert.equal(fx.Shell.Current.NoticeText, ApprovalDetailPageViewModel.NotFoundNotice)
        assert.equal(fx.Shell.Current.IsPopulated, true)
        fx.Shell.dispose()
    })

    it('a non-resolver gets no detail page and no badge: the link is ignored and nothing about approvals is asked', async () =>
    {
        const fx = new ShellFixture().WithApproval()
        await fx.Shell.Start(fx.Client, ShellFixture.Outsider(), DeepLink.Of('?approval=a'))
        await Tick.Settle()
        assert.ok(fx.Shell.Current instanceof ClientsPageViewModel)
        assert.equal(fx.Shell.PendingApprovals.IsVisible, false)
        assert.equal(fx.AutomationRequests, 0)
        assert.equal(fx.Poll.Starts, 0)
        // No session at all (as before Lane F2): no badge either.
        const bare = new ShellFixture().WithApproval()
        await bare.Shell.Start(bare.Client)
        assert.equal(bare.AutomationRequests, 0)
    })

    it('a resolver without a link opens Clients and the header badge counts the pending agent approvals', async () =>
    {
        const fx = new ShellFixture().WithApproval()
        await fx.Shell.Start(fx.Client, ShellFixture.Staff())
        await Tick.Settle()
        assert.ok(fx.Shell.Current instanceof ClientsPageViewModel)
        assert.equal(fx.Shell.PendingApprovals.IsVisible, true)
        assert.equal(fx.Shell.PendingApprovals.Text, '1 agent approval')
        assert.equal(fx.Poll.Running, 1)
        fx.Shell.PendingApprovals.OpenCommand.Execute(undefined)
        await Tick.Settle()
        assert.equal(fx.Shell.ActiveSection, LedgerSection.Approvals, 'the badge brings Approvals forward')
        assert.ok(fx.Shell.Current instanceof ApprovalsPageViewModel)
        fx.Shell.dispose()
    })

    it('disposing the shell (the app discarded) stops the badge poll', async () =>
    {
        const fx = new ShellFixture().WithApproval()
        await fx.Shell.Start(fx.Client, ShellFixture.Staff())
        assert.equal(fx.Poll.Running, 1)
        fx.Shell.dispose()
        assert.equal(fx.Poll.Running, 0)
        assert.equal(fx.Visibility.Watchers, 0)
    })

    it('Back with a notice hands it to the page it returns to', async () =>
    {
        const fx = new ShellFixture()
        await fx.Shell.Start(fx.Client)
        const list = fx.Shell.Current
        fx.Shell.Present(new ClientDetailPageViewModel(fx.Shell, 'acme'))
        fx.Shell.Back('Gone.')
        assert.equal(fx.Shell.Current, list)
        assert.equal(list?.NoticeText, 'Gone.')
        // Opening another detail and coming back without a notice clears it: it was about the earlier one.
        fx.Shell.Present(new ClientDetailPageViewModel(fx.Shell, 'acme'))
        fx.Shell.Back()
        assert.equal(list?.NoticeText, '')
        assert.equal(list?.HasNotice, false)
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
    public readonly Poll = new ManualPoll()
    public readonly Shell = FakeLoader.App(p =>
    {
        p.register(AppSessionService.Key, q => new AppSessionService(q))
        p.register(LedgerShellService.Key, q => new LedgerShellService(q, this.Poll.Start, new ManualVisibility()))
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

// A signed-in staff member and the realm's end-session answer to Log out.
class BootFixture
{
    public static readonly EndSession = 'https://login.test/realms/central/protocol/openid-connect/logout?id_token_hint=t&client_id=pragmatic-ledger&post_logout_redirect_uri=https%3A%2F%2Fledger.test%2Fsigned-out'

    public static Session(): AppSession
    {
        return AppSession.FromWire({ subject: 's1', claims: { email: ['ann@pragmatic.test'], app_roles: ['staff'] } }, LedgerShellConfig.Config)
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
        const reloader = new FakePage()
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

    it('StartShell hands the shell the deep link the boot read: a staff member lands on the approval', async () =>
    {
        const fx = new ShellFixture().WithApproval()
        const loader = new FakeLoader()
        const boot = new LedgerBoot(fx.Client, loader, new FakePage())
        const app = await boot.LoadShell()
        await boot.StartShell(app, BootFixture.Session(), fx.Client, DeepLink.Of('?approval=a'))
        await Tick.Settle()
        const shell = app.Services.getRequired(LedgerShellService.Key)
        assert.ok(shell.Current instanceof ApprovalDetailPageViewModel)
        assert.equal(shell.Current.ApprovalId, 'a')
        shell.dispose()
    })

    it('the whole boot at /?approval=a with a staff session opens that approval', async () =>
    {
        const fx = new ShellFixture().WithApproval()
        fx.Server.Ok('GET', LedgerShellConfig.Config.Paths.Session, { subject: 's1', claims: { email: ['ann@pragmatic.test'], app_roles: ['staff'] } })
        const loader = new FakeLoader()
        const outcome = await new LedgerBoot(fx.BootClient, loader, new FakePage('/', '?approval=a')).Start()
        await Tick.Settle()
        assert.equal(outcome, BootOutcome.Shell)
        const shell = loader.Shell.Services.getRequired(LedgerShellService.Key)
        assert.ok(shell.Current instanceof ApprovalDetailPageViewModel)
        assert.equal(shell.Current.ApprovalId, 'a')
        shell.dispose()
    })

    it('signed out at /?approval=a, the browser leaves for sign-in carrying return=/?approval=a', async () =>
    {
        const fx = new ShellFixture()
        fx.Server.Fail('GET', LedgerShellConfig.Config.Paths.Session, 401, 'Not signed in')
        const page = new FakePage('/', '?approval=a')
        assert.equal(await new LedgerBoot(fx.BootClient, new FakeLoader(), page).Start(), BootOutcome.Redirected)
        assert.equal(page.Visited.length, 1)
        const begin = new URL(page.Visited[0], 'https://ledger.test')
        assert.equal(begin.pathname, LedgerShellConfig.Config.Paths.OidcBegin)
        assert.equal(begin.searchParams.get('return'), '/?approval=a')
    })

    it('a resolver session in the boot starts the badge; a non-resolver session does not', async () =>
    {
        const fx = new ShellFixture().WithApproval()
        const staff = new FakeLoader()
        const boot = new LedgerBoot(fx.Client, staff, new FakePage())
        await boot.StartShell(await boot.LoadShell(), BootFixture.Session())
        assert.equal(staff.Poll.Running, 1)
        staff.Shell.Services.getRequired(LedgerShellService.Key).dispose()
        const outsider = new FakeLoader()
        const other = new LedgerBoot(fx.Client, outsider, new FakePage())
        await other.StartShell(await other.LoadShell(), ShellFixture.Outsider())
        assert.equal(outsider.Poll.Starts, 0)
        assert.equal(outsider.Shell.Services.getRequired(LedgerShellService.Key).PendingApprovals.IsVisible, false)
    })

    it('Log out in the shell header ends the realm session too: the browser leaves for its end-session, once, without a reload', async () =>
    {
        const fx = new ShellFixture()
        fx.Server.Ok('POST', LedgerShellConfig.Config.Paths.Logout, { redirect: BootFixture.EndSession })
        const page = new FakePage()
        const boot = new LedgerBoot(fx.BootClient, new FakeLoader(), page)
        const app = await boot.LoadShell()
        await boot.StartShell(app, BootFixture.Session())
        const service = app.Services.getRequired(AppSessionService.Key)
        await Promise.all([service.Logout(), service.Logout()])
        await service.Logout()
        assert.deepEqual(page.Visited, [BootFixture.EndSession])
        assert.equal(page.Count, 0)
        assert.equal(fx.Server.Requests.filter(r => r.Path === LedgerShellConfig.Config.Paths.Logout).length, 1)
    })

    it('shows the sign-in page at /signed-out, without probing the session or leaving for the realm', async () =>
    {
        const fx = new ShellFixture()
        const page = new FakePage(LedgerShellConfig.Config.Paths.SignedOut)
        const loader = new FakeLoader()
        const outcome = await new LedgerBoot(fx.BootClient, loader, page).Start()
        assert.equal(outcome, BootOutcome.SignedOut)
        assert.deepEqual(loader.Mounted, [loader.SignIn])
        assert.deepEqual(page.Visited, [])
        assert.deepEqual(fx.Server.Requests, [])
        assert.equal(loader.SignIn.Services.getRequired(LedgerSignInHost.Key).Page.ErrorText, '')
    })

    it('elsewhere a signed-out visitor goes straight to the realm sign-in', async () =>
    {
        const fx = new ShellFixture()
        fx.Server.Fail('GET', LedgerShellConfig.Config.Paths.Session, 401, 'Not signed in')
        const page = new FakePage('/')
        const outcome = await new LedgerBoot(fx.BootClient, new FakeLoader(), page).Start()
        assert.equal(outcome, BootOutcome.Redirected)
        assert.equal(page.Visited.length, 1)
        assert.ok(page.Visited[0].startsWith(LedgerShellConfig.Config.Paths.OidcBegin), page.Visited[0])
    })

    it('ShowSignInError puts the reason on the sign-in page', async () =>
    {
        const loader = new FakeLoader()
        const boot = new LedgerBoot(new ShellFixture().Client, loader, new FakePage())
        const app = await boot.LoadSignIn()
        boot.ShowSignInError(app, "Can't reach Pragmatic Ledger: offline")
        assert.equal(app.Services.getRequired(LedgerSignInHost.Key).Page.ErrorText, "Can't reach Pragmatic Ledger: offline")
    })
})
