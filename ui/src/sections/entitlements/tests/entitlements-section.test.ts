import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PageState } from '../../../shell/page-view-model.js'
import { FakeLedgerServer, TestPageHost } from '../../../tests/ledger-test-fixtures.js'
import { ClientDetailPageViewModel } from '../../clients/client-detail-page-view-model.js'
import { EntitlementsPageViewModel } from '../entitlements-page-view-model.js'

describe('Entitlements page', () =>
{
    it('lists every entitlement with its delivered flag; the client opens its detail', async () =>
    {
        const server = new FakeLedgerServer().Ok('GET', '/api/ledger/entitlements', {
            Entitlements: [
                { TenantId: 'acme-main', ClientId: 'acme', ClientName: 'Acme', PlanId: 'team', State: 'active', Version: 3, Delivered: true },
                { TenantId: 'jo-shop', ClientId: 'jo', ClientName: 'Jo', PlanId: 'solo', State: 'suspended', Version: 1, Delivered: false },
            ],
        })
        const host = new TestPageHost(server)
        const page = new EntitlementsPageViewModel(host)
        await page.Refresh()
        assert.equal(page.State, PageState.Populated)
        assert.equal(page.Rows.Get(0)?.TenantId, 'acme-main')
        assert.equal(page.Rows.Get(0)?.DeliveredLabel, 'yes')
        assert.equal(page.Rows.Get(0)?.VersionText, '3')
        assert.equal(page.Rows.Get(1)?.StateLabel, 'Suspended')
        assert.equal(page.Rows.Get(1)?.DeliveredLabel, 'no')
        page.Rows.Get(1)?.OpenCommand.Execute()
        const detail = host.Presented[0]
        assert.ok(detail instanceof ClientDetailPageViewModel)
        assert.equal(detail.ClientId, 'jo')
    })

    it('none -> Empty; a failure -> Error', async () =>
    {
        const empty = new EntitlementsPageViewModel(new TestPageHost(new FakeLedgerServer().Ok('GET', '/api/ledger/entitlements', { Entitlements: [] })))
        await empty.Refresh()
        assert.equal(empty.State, PageState.Empty)
        const failing = new EntitlementsPageViewModel(new TestPageHost(new FakeLedgerServer().Fail('GET', '/api/ledger/entitlements', 502, 'bad gateway')))
        await failing.Refresh()
        assert.equal(failing.ErrorText, 'bad gateway')
    })
})
