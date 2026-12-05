import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationCeiling, AutomationEndpoint, AutomationGate, CatalogueConsole, InMemoryApprovalRepository, InMemoryAutomationPolicyRepository, RouteCatalogue, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { CatalogueEntry, IAuditRepository } from '@pragmatic-tech-ai/pragmatic-app-host'
import { StaffApiRoutes } from '../staff-api-routes.js'
import type { LedgerService } from '../../ledger/ledger-service.js'

/**
 * The ledger console's mutating routes — the staff API plus the automation endpoint the gate wires — form a complete
 * action catalogue. This builds the live StaffApiRoutes.Definitions() and a real AutomationEndpoint into one table and
 * asserts over it, so a staff mutation added later with no id/ceiling breaks the build. The Paddle webhook (its own
 * public HMAC AppHost), the ledger internal API (Public, m2m, exempt) and the OIDC session routes are composed
 * elsewhere and are not part of this console catalogue.
 */
class Fixture
{
    private static readonly StaffRole = 'staff'
    private static readonly Issuer = 'https://login.pragmatic-tech.ai'
    private static readonly AddAdminId = 'ledger.admin.add'

    public static get AddAdmin(): string { return Fixture.AddAdminId }

    /** Every ledger action id mapped to its reviewed ceiling: the twelve staff mutations plus the three Bucket-2
     *  automation controls (None), which the gate must keep every service principal out of. */
    public static readonly Expected: ReadonlyMap<string, AutomationCeiling> = new Map([
        ['ledger.client.create', AutomationCeiling.Supervised],
        ['ledger.admin.add', AutomationCeiling.None],
        ['ledger.admin.remove', AutomationCeiling.Supervised],
        ['ledger.admin.remove-pending', AutomationCeiling.Supervised],
        ['ledger.person.add', AutomationCeiling.Supervised],
        ['ledger.person.remove', AutomationCeiling.Supervised],
        ['ledger.plan.grant', AutomationCeiling.Supervised],
        ['ledger.client.hold', AutomationCeiling.Supervised],
        ['ledger.client.release', AutomationCeiling.Supervised],
        ['ledger.plan.upsert', AutomationCeiling.Supervised],
        ['ledger.campaign.create', AutomationCeiling.Supervised],
        ['ledger.campaign.add-code', AutomationCeiling.Supervised],
        ['ledger.automation.policy-set', AutomationCeiling.None],
        ['ledger.automation.approval-approve', AutomationCeiling.None],
        ['ledger.automation.approval-refuse', AutomationCeiling.None],
    ])

    public static Table(): RouteTable
    {
        const routes = new StaffApiRoutes({} as LedgerService, {} as IAuditRepository, Fixture.StaffRole, Fixture.Issuer)
        const table = new RouteTable()
        for (const definition of routes.Definitions())
        {
            table.Add(definition)
        }
        const gate = new AutomationGate(new InMemoryAutomationPolicyRepository(), new InMemoryApprovalRepository())
        new AutomationEndpoint(gate, { Console: CatalogueConsole.Ledger, Resolver: { AppRole: Fixture.StaffRole } }).Register(table)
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

test('adding an admin is payload-discriminated, so its fallback takes the worst-case None ceiling', () =>
{
    const entry = RouteCatalogue.Of(Fixture.Table().All()).find(e => e.ActionId === Fixture.AddAdmin)
    assert.equal(entry?.Ceiling, AutomationCeiling.None)
})
