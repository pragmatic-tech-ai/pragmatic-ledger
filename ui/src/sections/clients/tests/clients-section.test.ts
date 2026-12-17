import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ClientKind } from '../../../api/ledger-wire.js'
import { PageState } from '../../../shell/page-view-model.js'
import { FakeLedgerServer, Samples, TestPageHost, Tick } from '../../../tests/ledger-test-fixtures.js'
import { ClientDetailPageViewModel } from '../client-detail-page-view-model.js'
import { ClientsPageViewModel } from '../clients-page-view-model.js'

class ClientsFixture
{
    public static readonly CentralIssuer = 'https://login.example/realms/central'

    public readonly Server = new FakeLedgerServer()
    public readonly Host = new TestPageHost(this.Server)

    public async List(): Promise<ClientsPageViewModel>
    {
        const page = new ClientsPageViewModel(this.Host)
        await page.Refresh()
        return page
    }

    public async Detail(detail = Samples.FullDetail()): Promise<ClientDetailPageViewModel>
    {
        this.Server
            .Ok('GET', '/api/ledger/clients/' + detail.ClientId, detail)
            .Ok('GET', '/api/ledger/plans', Samples.Plans())
            .Ok('GET', '/api/ledger/settings', { CentralIssuer: ClientsFixture.CentralIssuer })
        const page = new ClientDetailPageViewModel(this.Host, detail.ClientId)
        await page.Refresh()
        return page
    }
}

describe('Clients list', () =>
{
    it('loads one row per client with its labels', async () =>
    {
        const fx = new ClientsFixture()
        fx.Server.Ok('GET', '/api/ledger/clients', {
            Clients: [
                { ClientId: 'acme', Kind: 'organisation', Name: 'Acme', TenantCount: 3, Cap: 5, EntitlementState: 'suspended', CreatedAt: '2026-11-01T10:30:00Z' },
                { ClientId: 'jo', Kind: 'person', Name: 'Jo', TenantCount: 0, Cap: null, EntitlementState: null, CreatedAt: '2026-11-02T00:00:00Z' },
            ],
        })
        const page = await fx.List()
        assert.equal(page.State, PageState.Populated)
        assert.equal(page.Rows.Count, 2)
        const acme = page.Rows.Get(0)
        assert.equal(acme?.KindLabel, 'Organisation')
        assert.equal(acme?.TenantCountText, '3')
        assert.equal(acme?.CapLabel, '5')
        assert.equal(acme?.StateLabel, 'Suspended')
        assert.equal(acme?.CreatedLabel, '2026-11-01 10:30')
        const jo = page.Rows.Get(1)
        assert.equal(jo?.KindLabel, 'Person')
        assert.equal(jo?.TenantCountText, '0')
        assert.equal(jo?.CapLabel, '-')
        assert.equal(jo?.StateLabel, '-')
    })

    it('no clients -> Empty', async () =>
    {
        const fx = new ClientsFixture()
        fx.Server.Ok('GET', '/api/ledger/clients', { Clients: [] })
        const page = await fx.List()
        assert.equal(page.State, PageState.Empty)
        assert.equal(page.IsEmpty, true)
    })

    it('a failed load -> Error with the server text', async () =>
    {
        const fx = new ClientsFixture()
        fx.Server.Fail('GET', '/api/ledger/clients', 500, 'Database unavailable')
        const page = await fx.List()
        assert.equal(page.State, PageState.Error)
        assert.equal(page.ErrorText, 'Database unavailable')
    })

    it('Open presents the client detail', async () =>
    {
        const fx = new ClientsFixture()
        fx.Server.Ok('GET', '/api/ledger/clients', { Clients: [{ ClientId: 'acme', Kind: 'organisation', Name: 'Acme', TenantCount: 1, Cap: null, EntitlementState: null, CreatedAt: '2026-11-01T00:00:00Z' }] })
        const page = await fx.List()
        page.Rows.Get(0)?.OpenCommand.Execute()
        const detail = fx.Host.Presented[0]
        assert.ok(detail instanceof ClientDetailPageViewModel)
        assert.equal(detail.ClientId, 'acme')
    })

    it('Create refuses a blank name without calling the server', async () =>
    {
        const fx = new ClientsFixture()
        fx.Server.Ok('GET', '/api/ledger/clients', { Clients: [] })
        const page = await fx.List()
        page.NewName = '   '
        page.CreateCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Enter the new client\'s name.')
        assert.equal(fx.Server.Posts.length, 0)
    })

    it('Create posts Kind + Name and opens the created client', async () =>
    {
        const fx = new ClientsFixture()
        fx.Server
            .Ok('GET', '/api/ledger/clients', { Clients: [] })
            .Ok('POST', '/api/ledger/clients', Samples.Detail({ ClientId: 'jo', Kind: ClientKind.Person, Name: 'Jo' }))
        const page = await fx.List()
        page.SelectedKind = page.Kinds.ToArray().find(k => k.Value === ClientKind.Person)
        page.NewName = ' Jo '
        page.CreateCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, '')
        assert.deepEqual(fx.Server.LastPost?.Body, { Kind: 'person', Name: 'Jo' })
        assert.equal(page.NewName, '')
        const detail = fx.Host.Presented[0]
        assert.ok(detail instanceof ClientDetailPageViewModel)
        assert.equal(detail.ClientId, 'jo')
    })

    it('a refused create shows why and keeps the input', async () =>
    {
        const fx = new ClientsFixture()
        fx.Server
            .Ok('GET', '/api/ledger/clients', { Clients: [] })
            .Fail('POST', '/api/ledger/clients', 409, 'A client with that name exists')
        const page = await fx.List()
        page.NewName = 'Acme'
        page.CreateCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'A client with that name exists')
        assert.equal(page.NewName, 'Acme')
        assert.equal(fx.Host.Presented.length, 0)
    })
})

describe('Client detail', () =>
{
    it('shows profile, admins, people, the client account, each tenant, statements and payment references', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail()
        assert.equal(page.State, PageState.Populated)
        assert.equal(page.Name, 'Acme')
        assert.equal(page.KindLabel, 'Organisation')
        assert.equal(page.CampaignLabel, 'launch')
        assert.equal(page.InvitationLabel, 'EARLY')
        assert.equal(page.Admins.Get(0)?.Email, 'ann@acme.test')
        assert.equal(page.People.Get(0)?.Role, 'billing')
        // The client account: cap, state and client-scope limits/statements.
        assert.equal(page.CapLabel, '5')
        assert.equal(page.HasClientEntitlement, true)
        assert.equal(page.ClientStateLabel, 'Active')
        assert.equal(page.ClientLimitsText, 'tenants=5')
        assert.equal(page.ClientVersionText, '2')
        assert.equal(page.IsOnHold, false)
        assert.equal(page.HoldLabel, 'Not on hold')
        assert.equal(page.ClientStatements.Get(0)?.DeliveredLabel, '2026-11-02 00:01')
        // The tenant: its own subscription and entitlement.
        assert.equal(page.HasTenants, true)
        const tenant = page.Tenants.Get(0)
        assert.equal(tenant?.Name, 'Acme Main')
        assert.equal(tenant?.TenantId, 'acme-main')
        assert.equal(tenant?.HasSubscription, true)
        assert.equal(tenant?.SubscriptionStateLabel, 'Past due')
        assert.equal(tenant?.PaddleSubscriptionId, 'sub_1')
        assert.equal(tenant?.PaddleTransactionId, '-')
        assert.equal(tenant?.CurrentPeriodEndLabel, '2026-12-01 00:00')
        assert.equal(tenant?.EntitlementLimitsText, 'hives=5, verified-domains=10')
        assert.equal(tenant?.EntitlementVersionText, '3')
        assert.equal(tenant?.HoldLabel, 'Not on hold')
        assert.equal(tenant?.GrantLabel, 'From the subscription')
        assert.equal(tenant?.Statements.Get(0)?.DeliveredLabel, '2026-11-02 00:01')
        assert.equal(page.PaymentReferences.Get(0)?.KindLabel, 'Customer')
        assert.equal(page.PaymentReferences.Get(0)?.EventLabel, 'customer.created')
    })

    it('a bare client shows its empty blocks', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail(Samples.Detail())
        assert.equal(page.HasNoAdmins, true)
        assert.equal(page.HasNoPeople, true)
        assert.equal(page.HasNoTenants, true)
        assert.equal(page.HasNoClientEntitlement, true)
        assert.equal(page.HasNoClientStatements, true)
        assert.equal(page.HasNoPaymentReferences, true)
        assert.equal(page.CapLabel, '-')
        assert.equal(page.ClientLimitsText, '-')
    })

    it('offers only the plans not offered for purchase to grant each tenant', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail()
        const tenant = page.Tenants.Get(0)
        assert.deepEqual(tenant?.GrantPlans.ToArray().map(o => o.Value), ['partner'])
        assert.equal(tenant?.SelectedGrantPlan?.Label, 'Partner')
        assert.equal(tenant?.HasGrantPlans, true)
    })

    it('Add administrator posts the three fields, shows the answer and clears the form', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail(Samples.Detail())
        fx.Server.Ok('POST', '/api/ledger/clients/acme/admins', Samples.Detail({ Admins: [{ Issuer: 'https://idp', Subject: 'u2', Email: 'cy@acme.test' }] }))
        page.NewAdminIssuer = 'https://idp'
        page.NewAdminSubject = 'u2'
        page.NewAdminEmail = 'cy@acme.test'
        page.AddAdminCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { Issuer: 'https://idp', Subject: 'u2', Email: 'cy@acme.test' })
        assert.equal(page.Admins.Count, 1)
        assert.equal(page.HasAdmins, true)
        assert.equal(page.NewAdminEmail, '')
    })

    it('loads without the issuer prefill when the settings cannot be read, and asks for them once', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail(Samples.Detail())
        assert.equal(fx.Server.Requests.filter(r => r.Path === '/api/ledger/settings').length, 1)
        await page.Refresh()
        assert.equal(fx.Server.Requests.filter(r => r.Path === '/api/ledger/settings').length, 1)

        const failing = new ClientsFixture()
        failing.Server.Fail('GET', '/api/ledger/settings', 500, 'boom')
        failing.Server.Ok('GET', '/api/ledger/clients/acme', Samples.Detail()).Ok('GET', '/api/ledger/plans', Samples.Plans())
        const bare = new ClientDetailPageViewModel(failing.Host, 'acme')
        await bare.Refresh()
        assert.equal(bare.State, PageState.Populated)
        assert.equal(bare.NewAdminIssuer, '')
    })

    it('Add administrator refuses a missing issuer or email', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail(Samples.Detail())
        page.NewAdminIssuer = ''
        page.NewAdminEmail = 'cy@acme.test'
        page.AddAdminCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Enter the administrator\'s issuer and email (the subject may stay blank).')
        page.NewAdminIssuer = ClientsFixture.CentralIssuer
        page.NewAdminEmail = ' '
        page.AddAdminCommand.Execute()
        await Tick.Settle()
        assert.match(page.CommandErrorText, /issuer and email/)
        assert.equal(fx.Server.Posts.length, 0)
    })

    it('the issuer starts as the central login\'s; an admin added by email alone is pending until they sign in', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail(Samples.Detail())
        assert.equal(page.NewAdminIssuer, ClientsFixture.CentralIssuer)
        assert.match(page.AdminSubjectHint, /blank/)
        fx.Server.Ok('POST', '/api/ledger/clients/acme/admins', Samples.Detail({ PendingAdmins: [{ Issuer: ClientsFixture.CentralIssuer, Email: 'cy@acme.test', AddedAt: '2026-11-20T10:00:00.000Z' }] }))
        page.NewAdminEmail = ' cy@acme.test '
        page.AddAdminCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { Issuer: ClientsFixture.CentralIssuer, Email: 'cy@acme.test' })
        assert.equal(page.HasPendingAdmins, true)
        assert.equal(page.PendingAdmins.Get(0)?.Email, 'cy@acme.test')
        assert.equal(page.PendingAdmins.Get(0)?.AddedLabel, '2026-11-20 10:00')
        assert.equal(page.NewAdminIssuer, ClientsFixture.CentralIssuer, 'the issuer is offered again')
        assert.equal(page.NewAdminEmail, '')

        fx.Server.Ok('POST', '/api/ledger/clients/acme/admins/pending/remove', Samples.Detail())
        assert.equal(page.PendingAdmins.Get(0)?.RemoveCommand.CanExecute(), true, 'a row built during the add is enabled once it landed')
        page.PendingAdmins.Get(0)?.RemoveCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { Issuer: ClientsFixture.CentralIssuer, Email: 'cy@acme.test' })
        assert.equal(page.HasPendingAdmins, false)
    })

    it('Remove on an administrator posts its issuer and subject', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail()
        fx.Server.Ok('POST', '/api/ledger/clients/acme/admins/remove', Samples.Detail())
        page.Admins.Get(0)?.RemoveCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { Issuer: 'https://idp', Subject: 'u1' })
        assert.equal(page.Admins.Count, 0)
        assert.equal(page.HasNoAdmins, true)
    })

    it('Add person and Remove person', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail(Samples.Detail())
        fx.Server
            .Ok('POST', '/api/ledger/clients/acme/people', Samples.Detail({ People: [{ PersonId: 'p9', Name: 'Di', Email: 'di@x', Role: 'owner' }] }))
            .Ok('POST', '/api/ledger/clients/acme/people/p9/remove', Samples.Detail())
        page.NewPersonName = 'Di'
        page.NewPersonEmail = 'di@x'
        page.NewPersonRole = 'owner'
        page.AddPersonCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { Name: 'Di', Email: 'di@x', Role: 'owner' })
        assert.equal(page.People.Get(0)?.Name, 'Di')
        page.People.Get(0)?.RemoveCommand.Execute()
        await Tick.Settle()
        assert.equal(fx.Server.LastPost?.Path, '/api/ledger/clients/acme/people/p9/remove')
        assert.equal(page.People.Count, 0)
    })

    it('the account Hold needs a reason; with one it holds the whole client, and Release releases', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail()
        page.HoldCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Enter the reason for the hold.')
        const full = Samples.FullDetail()
        const held = { ...full, Hold: true, HoldReason: 'unpaid', ClientEntitlement: { ...full.ClientEntitlement!, State: 'suspended' as never } }
        fx.Server
            .Ok('POST', '/api/ledger/clients/acme/hold', held)
            .Ok('POST', '/api/ledger/clients/acme/release', full)
        page.HoldReason = 'unpaid'
        page.HoldCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { Reason: 'unpaid' })
        assert.equal(page.IsOnHold, true)
        assert.equal(page.HoldLabel, 'On hold: unpaid')
        assert.equal(page.ClientStateLabel, 'Suspended')
        assert.equal(page.HoldReason, '')
        page.ReleaseCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, {})
        assert.equal(page.IsOnHold, false)
    })

    it('a tenant Hold needs a reason; with one it holds that tenant alone, and Release releases', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail()
        const first = page.Tenants.Get(0)
        first?.HoldCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Enter the reason for the hold.')
        const full = Samples.FullDetail()
        const heldTenant = Samples.Tenant({ Entitlement: { ...full.Tenants[0]!.Entitlement!, Hold: true, HoldReason: 'abuse', State: 'suspended' as never } })
        fx.Server
            .Ok('POST', '/api/ledger/clients/acme/tenants/acme-main/hold', { ...full, Tenants: [heldTenant] })
            .Ok('POST', '/api/ledger/clients/acme/tenants/acme-main/release', full)
        if (first !== undefined)
        {
            first.HoldReason = 'abuse'
        }
        first?.HoldCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { Reason: 'abuse' })
        assert.equal(fx.Server.LastPost?.Path, '/api/ledger/clients/acme/tenants/acme-main/hold')
        assert.equal(page.Tenants.Get(0)?.IsOnHold, true)
        assert.equal(page.Tenants.Get(0)?.HoldLabel, 'On hold: abuse')
        assert.equal(page.Tenants.Get(0)?.EntitlementStateLabel, 'Suspended')
        assert.equal(page.IsOnHold, false, 'the client account itself is not held')
        page.Tenants.Get(0)?.ReleaseCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, {})
        assert.equal(fx.Server.LastPost?.Path, '/api/ledger/clients/acme/tenants/acme-main/release')
        assert.equal(page.Tenants.Get(0)?.IsOnHold, false)
    })

    it('Grant posts the chosen plan for the tenant', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail()
        const full = Samples.FullDetail()
        const grantedTenant = Samples.Tenant({ Entitlement: { ...full.Tenants[0]!.Entitlement!, PlanId: 'partner', Granted: true } })
        fx.Server.Ok('POST', '/api/ledger/clients/acme/grant', { ...full, Tenants: [grantedTenant] })
        page.Tenants.Get(0)?.GrantCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { TenantId: 'acme-main', PlanId: 'partner' })
        assert.equal(page.Tenants.Get(0)?.EntitlementPlan, 'partner')
        assert.equal(page.Tenants.Get(0)?.GrantLabel, 'Granted by staff')
    })

    it('a refused mutation shows the server text and keeps the detail', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail()
        fx.Server.Fail('POST', '/api/ledger/clients/acme/release', 409, 'Not on hold')
        page.ReleaseCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Not on hold')
        assert.equal(page.Admins.Count, 1)
        assert.equal(page.IsBusy, false)
    })

    it('a missing client -> Error', async () =>
    {
        const fx = new ClientsFixture()
        fx.Server.Fail('GET', '/api/ledger/clients/ghost', 404, 'No such client').Ok('GET', '/api/ledger/plans', Samples.Plans())
        const page = new ClientDetailPageViewModel(fx.Host, 'ghost')
        await page.Refresh()
        assert.equal(page.State, PageState.Error)
        assert.equal(page.ErrorText, 'No such client')
        assert.equal(page.Name, 'ghost')
    })

    it('Back asks the host', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail()
        page.BackCommand.Execute()
        assert.equal(fx.Host.Backs, 1)
    })

    it('raises the derived properties when a mutation lands', async () =>
    {
        const fx = new ClientsFixture()
        const page = await fx.Detail(Samples.Detail())
        const seen: string[] = []
        page.PropertyChanged('HasAdmins').subscribe(() => { seen.push('HasAdmins') })
        page.PropertyChanged('HoldLabel').subscribe(() => { seen.push('HoldLabel') })
        fx.Server.Ok('POST', '/api/ledger/clients/acme/release', Samples.FullDetail())
        page.ReleaseCommand.Execute()
        await Tick.Settle()
        assert.ok(seen.includes('HasAdmins'))
        assert.ok(seen.includes('HoldLabel'))
    })
})
