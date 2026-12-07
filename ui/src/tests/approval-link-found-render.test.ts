import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { RenderedLink } from './rendered-link.js'

// The compiled application initializes once per process, so each rendered approval link has its own test file.
describe('an approval link to an existing approval as rendered', () =>
{
    it('a link to an approval that exists shows its detail: the action, the request and the preview', async () =>
    {
        const shell = new RenderedLink()
        const pending = { id: 'b', status: 'pending', action: 'ledger.plan.upsert', method: 'POST', path: '/api/ledger/plans', preview: '{"Name":"Free"}', submittedAt: '2026-12-05T00:00:00.000Z', expiresAt: '2026-12-12T00:00:00.000Z' }
        shell.Server
            .Ok('GET', '/api/automation/approvals?status=pending', { approvals: [pending] })
            .Ok('GET', '/api/automation/approvals', { approvals: [pending] })
            .Ok('GET', '/api/automation/approvals/b', pending)
        try
        {
            await shell.Start('b')
            const texts = shell.VisibleTexts()
            assert.ok(texts.includes('ledger.plan.upsert'), texts.join(' | '))
            assert.ok(texts.includes('pending'))
            assert.ok(texts.includes('POST /api/ledger/plans'))
            assert.ok(texts.includes('{"Name":"Free"}'))
            assert.ok(texts.includes('2026-12-05 00:00'))
            assert.ok(!texts.includes('Loading the approval...'))
            // Resolved meanwhile: the detail's re-fetch shows the resolution.
            shell.Server.Ok('GET', '/api/automation/approvals/b', { ...pending, status: 'refused', resolvedBy: 'ann@pragmatic.test', resolvedAt: '2026-12-06T00:00:00.000Z', reason: 'not now' })
            await shell.RefreshCurrent()
            const after = shell.VisibleTexts()
            assert.ok(after.includes('refused'), after.join(' | '))
            assert.ok(after.includes('ann@pragmatic.test'))
            assert.ok(after.includes('not now'))
        }
        finally
        {
            shell.Shell.dispose()
        }
    })
})
