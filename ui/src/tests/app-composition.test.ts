import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { DataTemplate, DockPanel } from '@pragmatic-tech-ai/mural/basic'
import { ContentControl } from '@pragmatic-tech-ai/mural/framework/base/content-control.js'
import { AppSessionService } from '@pragmatic-tech-ai/pragmatic-app-shell'
import { app } from '../app.mu.js'
import { app as signIn } from '../sign-in.mu.js'
import { LedgerSignInHost } from '../boot/ledger-sign-in-host.js'
import { LedgerShellService } from '../shell/ledger-shell-service.js'

// The compiled applications: the shell's services and views, and the sign-in page.
describe('app.mu composition', () =>
{
    it('roots a DockPanel and registers the session and shell services', () =>
    {
        assert.ok(app.Resources.Root instanceof DockPanel)
        assert.ok(app.Services.get(AppSessionService.Key) instanceof AppSessionService)
        assert.ok(app.Services.get(LedgerShellService.Key) instanceof LedgerShellService)
    })

    it('merges the shell, navigation and section views', () =>
    {
        for (const key of ['LedgerSectionItemTemplate', 'ClientRowTemplate', 'AdminRowTemplate', 'PendingAdminRowTemplate', 'PersonRowTemplate', 'PlanRowTemplate',
            'PeopleRowTemplate', 'EntitlementRowTemplate', 'CampaignTemplate', 'InvitationCodeRowTemplate', 'ApprovalRowTemplate', 'AuditRowTemplate'])
        {
            assert.ok(app.Resources.Get(key) instanceof DataTemplate, key)
        }
    })
})

describe('sign-in.mu composition', () =>
{
    it('roots a ContentControl over the sign-in host', () =>
    {
        assert.ok(signIn.Resources.Root instanceof ContentControl)
        assert.ok(signIn.Services.get(LedgerSignInHost.Key) instanceof LedgerSignInHost)
    })
})
