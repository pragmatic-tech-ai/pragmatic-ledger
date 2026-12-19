import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationCeiling, AutomationEndpoint, AutomationGate, CatalogueConsole, InMemoryApprovalRepository, InMemoryAutomationPolicyRepository, OidcLoginEndpoint, RoleRef, RouteCatalogue, RouteRoleActionCatalogue, RouteTable, SessionCookie } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { ActionProbe, CatalogueEntry, IAuditRepository, Route } from '@pragmatic-tech-ai/pragmatic-app-host'
import { StaffApiRoutes } from '../staff-api-routes.js'
import type { LedgerService } from '../../ledger/ledger-service.js'
import { LedgerComponent } from '../../config/ledger-component.js'
import { LedgerApplication } from '../../host/ledger-application.js'
import { LedgerApiRoutes } from '@pragmatic-tech-ai/pragmatic-ledger-contract'

/**
 * The ledger console's mutating routes — the staff API plus the automation endpoint the gate wires — form a complete
 * action catalogue. This builds the live StaffApiRoutes.Definitions() and a real AutomationEndpoint into one table and
 * asserts over it, so a staff mutation added later with no id/ceiling breaks the build. The Paddle webhook (its own
 * public HMAC AppHost) is composed elsewhere. The table is built through the same mount steps LedgerApplication.Compose
 * uses (sign-in with the re-homed logout, the staff routes, the internal API flagged Reads, the automation endpoint),
 * so every route those steps mount is under the checks (a new mount step added to Compose must be added here too).
 */
class Fixture
{
    private static readonly CookieName = 'ledger_session'
    private static readonly Issuer = 'https://login.pragmatic-tech.ai'
    private static readonly CreateClientId = 'ledger.client.create'
    private static readonly AddAdminId = 'ledger.admin.add'
    private static readonly InviteId = 'ledger.admin.invite'
    private static readonly BindSubjectId = 'ledger.admin.bind-subject'
    private static readonly SubjectField = 'Subject'
    private static readonly IssuerField = 'Issuer'
    private static readonly EmailField = 'Email'

    public static get CreateClient(): string { return Fixture.CreateClientId }
    public static get AddAdmin(): string { return Fixture.AddAdminId }
    public static get Invite(): string { return Fixture.InviteId }
    public static get BindSubject(): string { return Fixture.BindSubjectId }

    public static AddAdminRoute(): Route
    {
        const route = Fixture.Table().All().find(r => r.ActionId === Fixture.AddAdminId)
        assert.notEqual(route, undefined, 'the admin.add route is in the table')
        return route as Route
    }

    public static Probe(body: Record<string, unknown> | undefined): ActionProbe
    {
        return { Params: new Map([['clientId', 'acme']]), Body: body }
    }

    /** Every ledger action id mapped to its reviewed ceiling: the fifteen staff mutations, the re-homed logout
     *  (Autonomous) and the three Bucket-2 automation controls (None), which the gate must keep every service principal out of. */
    public static readonly Expected: ReadonlyMap<string, AutomationCeiling> = new Map([
        ['ledger.client.create', AutomationCeiling.Supervised],
        ['ledger.admin.add', AutomationCeiling.None],
        ['ledger.admin.invite', AutomationCeiling.Supervised],
        ['ledger.admin.bind-subject', AutomationCeiling.None],
        ['ledger.admin.remove', AutomationCeiling.Supervised],
        ['ledger.admin.remove-pending', AutomationCeiling.Supervised],
        ['ledger.person.add', AutomationCeiling.Supervised],
        ['ledger.person.remove', AutomationCeiling.Supervised],
        ['ledger.plan.grant', AutomationCeiling.Supervised],
        ['ledger.client.set-cap', AutomationCeiling.Supervised],
        ['ledger.client.hold', AutomationCeiling.Supervised],
        ['ledger.client.release', AutomationCeiling.Supervised],
        ['ledger.tenant.hold', AutomationCeiling.Supervised],
        ['ledger.tenant.release', AutomationCeiling.Supervised],
        ['ledger.plan.upsert', AutomationCeiling.Supervised],
        ['ledger.campaign.create', AutomationCeiling.Supervised],
        ['ledger.campaign.add-code', AutomationCeiling.Supervised],
        ['ledger.session.logout', AutomationCeiling.Autonomous],
        ['ledger.automation.policy-set', AutomationCeiling.None],
        ['ledger.automation.approval-approve', AutomationCeiling.None],
        ['ledger.automation.approval-refuse', AutomationCeiling.None],
    ])

    public static Table(): RouteTable
    {
        const table = new RouteTable()
        LedgerApplication.MountSignIn(table, new OidcLoginEndpoint({} as never, {} as never, { Cookie: new SessionCookie({ Name: Fixture.CookieName, Secure: true }) } as never, {}))
        new StaffApiRoutes({} as LedgerService, {} as IAuditRepository, LedgerComponent.StaffRole, Fixture.Issuer).MountOn(table)
        LedgerApplication.MountInternalApi(table, new LedgerApiRoutes({} as never, {} as never))
        const gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository())
        new AutomationEndpoint(gate, { Console: CatalogueConsole.Ledger, Resolver: { AppRole: LedgerComponent.StaffRole } }).Register(table)
        return table
    }

    public static Ceilings(entries: readonly CatalogueEntry[]): Map<string, AutomationCeiling>
    {
        return new Map(entries.map(e => [e.ActionId, e.Ceiling]))
    }
}

test('the ledger console route table is a complete action catalogue', () =>
{
    assert.doesNotThrow(() => RouteCatalogue.AssertComplete(Fixture.Table().All()))
})

test('the catalogue pins every ledger id and its ceiling (staff mutations plus the three Bucket-2 automation controls)', () =>
{
    const ceilings = Fixture.Ceilings(RouteCatalogue.Of(Fixture.Table().All()))
    assert.deepEqual(ceilings, Fixture.Expected)
})

test('the three automation controls are None, so the gate keeps every service principal out', () =>
{
    const ceilings = Fixture.Ceilings(RouteCatalogue.Of(Fixture.Table().All()))
    assert.equal(ceilings.get('ledger.automation.policy-set'), AutomationCeiling.None)
    assert.equal(ceilings.get('ledger.automation.approval-approve'), AutomationCeiling.None)
    assert.equal(ceilings.get('ledger.automation.approval-refuse'), AutomationCeiling.None)
})

test('admin.add is split: the catalogue lists the None fallback and both variants (invite Supervised, bind-subject None)', () =>
{
    const entries = RouteCatalogue.Of(Fixture.Table().All())
    const add = entries.find(e => e.ActionId === Fixture.AddAdmin)
    const invite = entries.find(e => e.ActionId === Fixture.Invite)
    const bind = entries.find(e => e.ActionId === Fixture.BindSubject)
    assert.equal(add?.Ceiling, AutomationCeiling.None)
    assert.equal(add?.Variant, false)
    assert.equal(invite?.Ceiling, AutomationCeiling.Supervised)
    assert.equal(invite?.Variant, true)
    assert.equal(bind?.Ceiling, AutomationCeiling.None)
    assert.equal(bind?.Variant, true)
})

test('Resolve picks bind-subject (None) when Subject is a non-blank string', () =>
{
    const resolved = RouteCatalogue.Resolve(Fixture.AddAdminRoute(), Fixture.Probe({ Subject: 'central|abc', Issuer: 'https://login.pragmatic-tech.ai', Email: 'a@b.test' }))
    assert.deepEqual(resolved, { ActionId: Fixture.BindSubject, Ceiling: AutomationCeiling.None })
})

test('Resolve picks invite (Supervised) when Subject is null, blank or absent (a body object)', () =>
{
    const nulled = RouteCatalogue.Resolve(Fixture.AddAdminRoute(), Fixture.Probe({ Subject: null, Issuer: 'https://login.pragmatic-tech.ai', Email: 'a@b.test' }))
    const blank = RouteCatalogue.Resolve(Fixture.AddAdminRoute(), Fixture.Probe({ Subject: '   ', Issuer: 'https://login.pragmatic-tech.ai', Email: 'a@b.test' }))
    const absent = RouteCatalogue.Resolve(Fixture.AddAdminRoute(), Fixture.Probe({ Issuer: 'https://login.pragmatic-tech.ai', Email: 'a@b.test' }))
    for (const resolved of [nulled, blank, absent])
    {
        assert.deepEqual(resolved, { ActionId: Fixture.Invite, Ceiling: AutomationCeiling.Supervised })
    }
})

test('Resolve falls back to admin.add (None) when there is no body (or a non-object body, which the gate probes as absent)', () =>
{
    const resolved = RouteCatalogue.Resolve(Fixture.AddAdminRoute(), Fixture.Probe(undefined))
    assert.deepEqual(resolved, { ActionId: Fixture.AddAdmin, Ceiling: AutomationCeiling.None })
})

test('every catalogued action is reachable by an enumerated role', () =>
{
    assert.doesNotThrow(() => RouteRoleActionCatalogue.AssertComplete(Fixture.Table().All()))
})

test('the role→action projection names the staff role with its actions', () =>
{
    const staff = RoleRef.ApplicationRole(LedgerComponent.StaffRole)
    const set = RouteRoleActionCatalogue.Of(Fixture.Table().All()).All().find(s => s.Role.Equals(staff))
    assert.notEqual(set, undefined, 'the staff role is in the projection')
    const variantIds = RouteCatalogue.Of(Fixture.Table().All()).filter(e => e.Variant).map(e => e.ActionId)
    assert.ok(variantIds.length > 0, 'the table carries the admin.add variants')
    for (const id of [Fixture.CreateClient, Fixture.AddAdmin, ...variantIds])
    {
        assert.ok(set?.Actions.includes(id), `staff reaches ${id}`)
    }
})
