import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PageState } from '../../../shell/page-view-model.js'
import { FakeLedgerServer, TestPageHost } from '../../../tests/ledger-test-fixtures.js'
import { ClientDetailPageViewModel } from '../../clients/client-detail-page-view-model.js'
import { PeoplePageViewModel } from '../people-page-view-model.js'

describe('People page', () =>
{
    it('lists everyone with their client; the client opens its detail', async () =>
    {
        const server = new FakeLedgerServer().Ok('GET', '/api/ledger/people', {
            People: [{ PersonId: 'p1', ClientId: 'acme', ClientName: 'Acme', Name: 'Bob', Email: 'bob@acme.test', Role: 'billing' }],
        })
        const host = new TestPageHost(server)
        const page = new PeoplePageViewModel(host)
        await page.Refresh()
        assert.equal(page.State, PageState.Populated)
        const bob = page.Rows.Get(0)
        assert.equal(bob?.Name, 'Bob')
        assert.equal(bob?.ClientName, 'Acme')
        bob?.OpenCommand.Execute()
        const detail = host.Presented[0]
        assert.ok(detail instanceof ClientDetailPageViewModel)
        assert.equal(detail.ClientId, 'acme')
    })

    it('nobody -> Empty; a failure -> Error', async () =>
    {
        const empty = new PeoplePageViewModel(new TestPageHost(new FakeLedgerServer().Ok('GET', '/api/ledger/people', { People: [] })))
        await empty.Refresh()
        assert.equal(empty.State, PageState.Empty)
        const failing = new PeoplePageViewModel(new TestPageHost(new FakeLedgerServer().Fail('GET', '/api/ledger/people', 500, 'down')))
        await failing.Refresh()
        assert.equal(failing.State, PageState.Error)
        assert.equal(failing.ErrorText, 'down')
    })
})
