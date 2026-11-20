import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { TextBlock } from '@pragmatic-tech-ai/mural/basic'
import { HeadlessTarget } from '@pragmatic-tech-ai/mural/visual-engine'
import { Visibility, type Visual } from '@pragmatic-tech-ai/mural/runtime'
import { LedgerApiClient } from '../api/ledger-api-client.js'
import { app } from '../app.mu.js'
import { LedgerSection } from '../shell/ledger-section.js'
import { LedgerShellService } from '../shell/ledger-shell-service.js'
import { FakeLedgerServer, TestPageHost } from './ledger-test-fixtures.js'

/** The shell mounted on a headless target over a fake staff API; reads the text a person would see. */
class RenderedShell
{
    private static readonly Width = 1280
    private static readonly Height = 900

    public readonly Server = new FakeLedgerServer().Ok('GET', '/api/ledger/clients', { Clients: [] })
    private readonly target = new HeadlessTarget(RenderedShell.Width, RenderedShell.Height)

    public get Shell(): LedgerShellService
    {
        return app.Services.getRequired(LedgerShellService.Key)
    }

    public async Start(): Promise<void>
    {
        app.initialize(this.target as never)
        await this.Shell.Start(new LedgerApiClient(TestPageHost.Config, this.Server.Fetch))
        this.target.Flush()
    }

    public async Open(section: LedgerSection): Promise<void>
    {
        const loading = this.Shell.Select(section)
        this.target.Flush()
        await loading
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

describe('the Campaigns page as rendered', () =>
{
    it('shows the campaigns the staff API lists (the live reply shape), not the empty state', async () =>
    {
        const shell = new RenderedShell()
        shell.Server.Ok('GET', '/api/ledger/campaigns', { Campaigns: [{ CampaignId: 'launch-test', Name: 'Launch test', CreatedAt: '2026-11-20T22:47:58.624Z', Codes: [{ Code: 'LAUNCH-TEST', MaxUses: null, Uses: 0, ExpiresAt: null }] }] })
        await shell.Start()
        await shell.Open(LedgerSection.Campaigns)
        const texts = shell.VisibleTexts()
        assert.ok(texts.includes('Launch test'), texts.join(' | '))
        assert.ok(texts.includes('LAUNCH-TEST'))
        assert.ok(texts.includes('0 / unlimited'))
        assert.ok(!texts.includes('No campaigns yet.'))
        assert.ok(!texts.includes('Loading campaigns...'))
        assert.ok(texts.some(t => t.startsWith('Ids use lowercase letters')), 'the campaign id rule is shown')
    })
})
