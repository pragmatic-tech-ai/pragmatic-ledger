import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { TextBlock } from '@pragmatic-tech-ai/mural/basic'
import { HeadlessTarget } from '@pragmatic-tech-ai/mural/visual-engine'
import { Visibility, type Visual } from '@pragmatic-tech-ai/mural/runtime'
import { AppSession, DeepLink } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { LedgerApiClient } from '../api/ledger-api-client.js'
import { app } from '../app.mu.js'
import { LedgerShellConfig } from '../boot/ledger-shell-config.js'
import { ApprovalDetailPageViewModel } from '../sections/approvals/approval-detail-page-view-model.js'
import { LedgerShellService } from '../shell/ledger-shell-service.js'
import { FakeLedgerServer, TestPageHost, Tick } from './ledger-test-fixtures.js'

/** The compiled shell on a headless target over a fake staff API, started by a staff resolver from an approval link. */
class RenderedLink
{
    private static readonly Width = 1280
    private static readonly Height = 900

    public readonly Server = new FakeLedgerServer()
    private readonly target = new HeadlessTarget(RenderedLink.Width, RenderedLink.Height)

    public get Shell(): LedgerShellService
    {
        return app.Services.getRequired(LedgerShellService.Key)
    }

    public async Start(approvalId: string): Promise<void>
    {
        const session = AppSession.FromWire({ subject: 's1', claims: { email: ['ann@pragmatic.test'], app_roles: [LedgerShellConfig.ResolverRole] } }, LedgerShellConfig.Config)
        app.initialize(this.target as never)
        await this.Shell.Start(new LedgerApiClient(TestPageHost.Config, this.Server.Fetch), session, DeepLink.Of('?approval=' + approvalId))
        await Tick.Settle()
        this.target.Flush()
    }

    public async Recount(): Promise<void>
    {
        await this.Shell.PendingApprovals.Recount()
        this.target.Flush()
    }

    // The text of every TextBlock not under a collapsed element.
    public VisibleTexts(visual: Visual = app.Resources.Root as Visual, found: string[] = []): string[]
    {
        if ((visual as unknown as { Visibility?: Visibility }).Visibility === Visibility.Collapsed)
        {
            return found
        }
        if (visual instanceof TextBlock && typeof visual.Text === 'string' && visual.Text.length > 0)
        {
            found.push(visual.Text)
        }
        for (const child of (visual as unknown as { visualChildren: readonly Visual[] }).visualChildren)
        {
            this.VisibleTexts(child, found)
        }
        return found
    }
}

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
