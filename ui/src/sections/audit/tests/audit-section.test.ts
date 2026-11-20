import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PageState } from '../../../shell/page-view-model.js'
import { FakeLedgerServer, TestPageHost } from '../../../tests/ledger-test-fixtures.js'
import { AuditPageViewModel } from '../audit-page-view-model.js'

describe('Audit page', () =>
{
    it('lists the entries in the server order', async () =>
    {
        const server = new FakeLedgerServer().Ok('GET', '/api/ledger/audit', {
            Entries: [
                { At: '2026-11-20T09:15:00Z', Actor: 'ann@pragmatic.test', Action: 'client.hold', Target: 'acme', Status: 'ok', Note: 'unpaid' },
                { At: '2026-11-19T08:00:00Z', Actor: 'paddle', Action: 'subscription.updated', Target: 'acme', Status: 'ok', Note: null },
            ],
        })
        const page = new AuditPageViewModel(new TestPageHost(server))
        await page.Refresh()
        assert.equal(page.State, PageState.Populated)
        assert.deepEqual(page.Rows.ToArray().map(r => r.Action), ['client.hold', 'subscription.updated'])
        assert.equal(page.Rows.Get(0)?.AtLabel, '2026-11-20 09:15')
        assert.equal(page.Rows.Get(0)?.NoteLabel, 'unpaid')
        assert.equal(page.Rows.Get(1)?.NoteLabel, '-')
    })

    it('none -> Empty; a failure -> Error', async () =>
    {
        const empty = new AuditPageViewModel(new TestPageHost(new FakeLedgerServer().Ok('GET', '/api/ledger/audit', { Entries: [] })))
        await empty.Refresh()
        assert.equal(empty.State, PageState.Empty)
        const failing = new AuditPageViewModel(new TestPageHost(new FakeLedgerServer().Fail('GET', '/api/ledger/audit', 500, 'down')))
        await failing.Refresh()
        assert.equal(failing.State, PageState.Error)
    })
})
