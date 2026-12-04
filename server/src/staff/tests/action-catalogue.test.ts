import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationCeiling, RouteCatalogue, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { IAuditRepository } from '@pragmatic-tech-ai/pragmatic-app-host'
import { StaffApiRoutes } from '../staff-api-routes.js'
import type { LedgerService } from '../../ledger/ledger-service.js'

/**
 * The staff API's mutating routes form a complete action catalogue. This builds the live StaffApiRoutes.Definitions()
 * into a table and asserts over it, so a staff mutation added later with no id/ceiling breaks the build. The Paddle
 * webhook (POST /webhooks/paddle) is deliberately absent: it runs on a separate public HMAC-signed AppHost, not a
 * staff session mutation, so it is not part of this catalogue.
 */
class Fixture
{
    private static readonly StaffRole = 'staff'
    private static readonly Issuer = 'https://login.pragmatic-tech.ai'
    private static readonly ExpectedEntryCount = 12
    private static readonly AddAdminId = 'ledger.admin.add'

    public static get ExpectedCount(): number { return Fixture.ExpectedEntryCount }
    public static get AddAdmin(): string { return Fixture.AddAdminId }

    public static Table(): RouteTable
    {
        const routes = new StaffApiRoutes({} as LedgerService, {} as IAuditRepository, Fixture.StaffRole, Fixture.Issuer)
        const table = new RouteTable()
        for (const definition of routes.Definitions())
        {
            table.Add(definition)
        }
        return table
    }
}

test('the ledger staff route table is a complete action catalogue', () =>
{
    assert.doesNotThrow(() => RouteCatalogue.AssertComplete(Fixture.Table().All()))
})

test('the catalogue has one entry per staff mutation (twelve)', () =>
{
    assert.equal(RouteCatalogue.Of(Fixture.Table().All()).length, Fixture.ExpectedCount)
})

test('adding an admin is payload-discriminated (subject-bind vs pending), so it takes the worst-case None ceiling', () =>
{
    const entry = RouteCatalogue.Of(Fixture.Table().All()).find(e => e.ActionId === Fixture.AddAdmin)
    assert.equal(entry?.Ceiling, AutomationCeiling.None)
})
