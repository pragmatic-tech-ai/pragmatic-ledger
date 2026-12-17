import { AppShellConfig, SignInMethod } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { LedgerApiClient } from '../api/ledger-api-client.js'
import type { ClientDetail, TenantDetail } from '../api/ledger-wire.js'
import type { ILedgerPageHost } from '../shell/page-host.js'
import type { IPageVisibility } from '../shell/page-visibility.js'
import type { PageViewModel } from '../shell/page-view-model.js'

// One request the fake server received.
export interface RecordedRequest
{
    readonly Method: string
    readonly Path: string
    readonly Body: unknown
}

// A fake answer: a status and a JSON body.
export interface FakeAnswer
{
    readonly Status: number
    readonly Body: unknown
}

// A fake staff API behind a fetch stand-in: answers "METHOD /path" from
// registered handlers (404 otherwise) and records every request.
export class FakeLedgerServer
{
    public readonly Requests: RecordedRequest[] = []
    private readonly routes = new Map<string, (body: unknown) => FakeAnswer>()

    public On(method: string, path: string, answer: (body: unknown) => FakeAnswer): FakeLedgerServer
    {
        this.routes.set(method + ' ' + path, answer)
        return this
    }

    public Ok(method: string, path: string, body: unknown): FakeLedgerServer
    {
        return this.On(method, path, () => ({ Status: 200, Body: body }))
    }

    public Fail(method: string, path: string, status: number, error: string): FakeLedgerServer
    {
        return this.On(method, path, () => ({ Status: status, Body: { error } }))
    }

    public get Fetch(): (url: string, init: RequestInit) => Promise<Response>
    {
        return async (url: string, init: RequestInit) =>
        {
            const method = init.method ?? 'GET'
            const body = typeof init.body === 'string' ? JSON.parse(init.body) as unknown : undefined
            this.Requests.push({ Method: method, Path: url, Body: body })
            const handler = this.routes.get(method + ' ' + url)
            const answer = handler === undefined ? { Status: 404, Body: { error: 'Not found: ' + url } } : handler(body)
            return new Response(JSON.stringify(answer.Body), { status: answer.Status, headers: { 'content-type': 'application/json' } })
        }
    }

    // The requests that were mutations (POSTs).
    public get Posts(): RecordedRequest[]
    {
        return this.Requests.filter(r => r.Method === 'POST')
    }

    public get LastPost(): RecordedRequest | undefined
    {
        const posts = this.Posts
        return posts[posts.length - 1]
    }
}

// The page host the pages see: a real client over the fake server; records presented pages and Back.
export class TestPageHost implements ILedgerPageHost
{
    public static readonly Config = new AppShellConfig({ ProductName: 'Pragmatic Ledger', SignInMethods: [SignInMethod.Oidc] })

    public readonly Client: LedgerApiClient
    public readonly Presented: PageViewModel[] = []
    public Backs = 0
    public readonly BackNotices: Array<string | undefined> = []

    public constructor(public readonly Server: FakeLedgerServer = new FakeLedgerServer())
    {
        this.Client = new LedgerApiClient(TestPageHost.Config, Server.Fetch)
    }

    public Present(page: PageViewModel): void
    {
        this.Presented.push(page)
        void page.Refresh()
    }

    public Back(notice?: string): void
    {
        this.Backs++
        this.BackNotices.push(notice)
    }
}

// A poll that never fires on its own: the test drives the tick and counts starts and stops.
export class ManualPoll
{
    public Ticks: Array<() => void> = []
    public Starts = 0
    public Stops = 0

    public get Start(): (tick: () => void) => () => void
    {
        return tick =>
        {
            this.Starts++
            this.Ticks.push(tick)
            return () => { this.Stops++ }
        }
    }

    public get Running(): number
    {
        return this.Starts - this.Stops
    }

    public Fire(): void
    {
        this.Ticks[this.Ticks.length - 1]?.()
    }
}

// The page's visibility, switched by the test.
export class ManualVisibility implements IPageVisibility
{
    public IsHidden = false
    public Watchers = 0
    private listener: (() => void) | undefined

    public Watch(changed: () => void): () => void
    {
        this.Watchers++
        this.listener = changed
        return () =>
        {
            this.Watchers--
            this.listener = undefined
        }
    }

    public Set(hidden: boolean): void
    {
        this.IsHidden = hidden
        this.listener?.()
    }
}

// Lets pending promise continuations run.
export class Tick
{
    public static Next(): Promise<void>
    {
        return new Promise(resolve => setImmediate(resolve))
    }

    public static async Settle(): Promise<void>
    {
        for (let i = 0; i < 10; i++)
        {
            await Tick.Next()
        }
    }
}

// Wire samples.
export class Samples
{
    public static Detail(overrides: Partial<ClientDetail> = {}): ClientDetail
    {
        return {
            ClientId: 'acme',
            Kind: 'organisation' as ClientDetail['Kind'],
            Name: 'Acme',
            CreatedAt: '2026-11-01T10:30:00.000Z',
            CampaignId: null,
            InvitationCode: null,
            Admins: [],
            PendingAdmins: [],
            People: [],
            Cap: null,
            Hold: false,
            HoldReason: null,
            ClientEntitlement: null,
            ClientStatements: [],
            Tenants: [],
            PaymentReferences: [],
            ...overrides,
        }
    }

    public static Tenant(overrides: Partial<TenantDetail> = {}): TenantDetail
    {
        return {
            TenantId: 'acme-main',
            Name: 'Acme Main',
            CreatedAt: '2026-11-01T10:30:00.000Z',
            Subscription: {
                PlanId: 'team', State: 'past-due' as never, PaddleSubscriptionId: 'sub_1', PaddleCustomerId: 'ctm_1',
                PaddleTransactionId: null, CurrentPeriodEnd: '2026-12-01T00:00:00Z', CancelsAt: null, UpdatedAt: '2026-11-02T00:00:00Z',
            },
            Entitlement: {
                PlanId: 'team', State: 'active' as never, Limits: { hives: 5, 'verified-domains': 10 }, Version: 3, Hold: false,
                HoldReason: null, Granted: false, UpdatedAt: '2026-11-02T00:00:00Z',
            },
            Statements: [{ Version: 3, State: 'delivered', CreatedAt: '2026-11-02T00:00:00Z', DeliveredAt: '2026-11-02T00:01:00Z', Attempts: 1, LastError: null }],
            ...overrides,
        }
    }

    public static FullDetail(): ClientDetail
    {
        return Samples.Detail({
            CampaignId: 'launch',
            InvitationCode: 'EARLY',
            Admins: [{ Issuer: 'https://idp', Subject: 'u1', Email: 'ann@acme.test' }],
            People: [{ PersonId: 'p1', Name: 'Bob', Email: 'bob@acme.test', Role: 'billing' }],
            Cap: 5,
            ClientEntitlement: { State: 'active' as never, Limits: { tenants: 5 }, Version: 2, UpdatedAt: '2026-11-02T00:00:00Z' },
            ClientStatements: [{ Version: 2, State: 'delivered', CreatedAt: '2026-11-02T00:00:00Z', DeliveredAt: '2026-11-02T00:01:00Z', Attempts: 1, LastError: null }],
            Tenants: [Samples.Tenant()],
            PaymentReferences: [{ Kind: 'customer' as never, PaddleId: 'ctm_1', RecordedAt: '2026-11-02T00:00:00Z', EventType: 'customer.created' }],
        })
    }

    public static Plans(): unknown
    {
        return {
            Plans: [
                { PlanId: 'team', Name: 'Team', Description: 'For teams', Limits: { seats: 5 }, PaddlePriceId: 'pri_1', Offered: true },
                { PlanId: 'partner', Name: 'Partner', Description: '', Limits: { seats: 50 }, PaddlePriceId: null, Offered: false },
            ],
        }
    }
}
