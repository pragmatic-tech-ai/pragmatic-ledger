import { TextBlock } from '@pragmatic-tech-ai/mural/basic'
import { HeadlessTarget } from '@pragmatic-tech-ai/mural/visual-engine'
import { Visibility, type Visual } from '@pragmatic-tech-ai/mural/runtime'
import { AppSession, DeepLink } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { LedgerApiClient } from '../api/ledger-api-client.js'
import { app } from '../app.mu.js'
import { LedgerShellConfig } from '../boot/ledger-shell-config.js'
import { LedgerShellService } from '../shell/ledger-shell-service.js'
import { FakeLedgerServer, TestPageHost, Tick } from './ledger-test-fixtures.js'

/** The compiled shell on a headless target over a fake staff API, started by a staff resolver from an approval link. */
export class RenderedLink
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

    public async RefreshCurrent(): Promise<void>
    {
        await this.Shell.Current?.Refresh()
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
