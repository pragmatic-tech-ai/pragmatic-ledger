import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ApprovalDetailPageViewModel } from '../sections/approvals/approval-detail-page-view-model.js'
import { RenderedLink } from './rendered-link.js'

// The compiled application initializes once per process, so each rendered approval link has its own test file.
describe('an approval link as rendered', () =>
{
    it('a link to an approval that does not exist shows the Approvals list with the not-found notice, and the header badge counts the pending one', async () =>
    {
        const shell = new RenderedLink()
        const pending = { id: 'a', status: 'pending', action: 'ledger.plan.upsert', method: 'POST', path: '/api/ledger/plans', preview: '{}', submittedAt: '2026-12-05T00:00:00.000Z', expiresAt: '2026-12-12T00:00:00.000Z' }
        shell.Server
            .Ok('GET', '/api/automation/approvals?status=pending', { approvals: [pending] })
            .Ok('GET', '/api/automation/approvals', { approvals: [pending] })
            .Fail('GET', '/api/automation/approvals/missing', 404, 'not_found')
        try
        {
            await shell.Start('missing')
            const texts = shell.VisibleTexts()
            assert.ok(texts.includes(ApprovalDetailPageViewModel.NotFoundNotice), texts.join(' | '))
            assert.ok(texts.includes('Approvals'))
            assert.ok(texts.includes('ledger.plan.upsert'), 'the list is populated, not blank')
            assert.ok(texts.includes('1 agent approval'), 'the header badge shows the pending count')
            // Approved elsewhere: the next count hides the badge.
            shell.Server.Ok('GET', '/api/automation/approvals?status=pending', { approvals: [] })
            await shell.Recount()
            assert.ok(!shell.VisibleTexts().some(t => t.endsWith('agent approval') || t.endsWith('agent approvals')), 'hidden at none')
        }
        finally
        {
            shell.Shell.dispose()
        }
    })
})
