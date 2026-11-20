import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PageState } from '../../../shell/page-view-model.js'
import { FakeLedgerServer, TestPageHost, Tick } from '../../../tests/ledger-test-fixtures.js'
import { CampaignsPageViewModel } from '../campaigns-page-view-model.js'

class CampaignsFixture
{
    public static readonly Launch = {
        CampaignId: 'launch',
        Name: 'Launch',
        CreatedAt: '2026-11-01T00:00:00Z',
        Codes: [{ Code: 'EARLY', MaxUses: 10, Uses: 3, ExpiresAt: '2026-12-31T00:00:00Z' }, { Code: 'OPEN', MaxUses: null, Uses: 7, ExpiresAt: null }],
    }

    public readonly Server = new FakeLedgerServer()
    public readonly Host = new TestPageHost(this.Server)

    public async Page(campaigns: unknown[] = [CampaignsFixture.Launch]): Promise<CampaignsPageViewModel>
    {
        this.Server.Ok('GET', '/api/ledger/campaigns', { Campaigns: campaigns })
        const page = new CampaignsPageViewModel(this.Host)
        await page.Refresh()
        return page
    }
}

describe('Campaigns page', () =>
{
    it('lists campaigns with their codes', async () =>
    {
        const fx = new CampaignsFixture()
        const page = await fx.Page()
        assert.equal(page.State, PageState.Populated)
        const launch = page.Campaigns.Get(0)
        assert.equal(launch?.Name, 'Launch')
        assert.equal(launch?.HasCodes, true)
        assert.equal(launch?.Codes.Get(0)?.UsesText, '3 / 10')
        assert.equal(launch?.Codes.Get(0)?.ExpiresLabel, '2026-12-31 00:00')
        assert.equal(launch?.Codes.Get(1)?.UsesText, '7 / unlimited')
        assert.equal(launch?.Codes.Get(1)?.ExpiresLabel, '-')
    })

    it('no campaigns -> Empty; a failure -> Error', async () =>
    {
        assert.equal((await new CampaignsFixture().Page([])).State, PageState.Empty)
        const fx = new CampaignsFixture()
        fx.Server.Fail('GET', '/api/ledger/campaigns', 500, 'boom')
        const page = new CampaignsPageViewModel(fx.Host)
        await page.Refresh()
        assert.equal(page.ErrorText, 'boom')
    })

    it('Create posts id + name, clears the form and reloads', async () =>
    {
        const fx = new CampaignsFixture()
        const page = await fx.Page([])
        fx.Server.Ok('POST', '/api/ledger/campaigns', { CampaignId: 'spring', Name: 'Spring', CreatedAt: '2026-11-20T00:00:00Z', Codes: [] })
        page.NewCampaignId = 'spring'
        page.NewCampaignName = 'Spring'
        page.CreateCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { CampaignId: 'spring', Name: 'Spring' })
        assert.equal(page.NewCampaignId, '')
        assert.equal(fx.Server.Requests.filter(r => r.Method === 'GET').length, 2)
    })

    it('Create refuses missing fields', async () =>
    {
        const fx = new CampaignsFixture()
        const page = await fx.Page([])
        page.NewCampaignId = 'spring'
        page.CreateCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Enter the campaign id and name.')
        assert.equal(fx.Server.Posts.length, 0)
    })

    it('Add code posts code, max uses and expiry, and shows the updated campaign', async () =>
    {
        const fx = new CampaignsFixture()
        const page = await fx.Page()
        const launch = page.Campaigns.Get(0)!
        fx.Server.Ok('POST', '/api/ledger/campaigns/launch/codes', {
            ...CampaignsFixture.Launch,
            Codes: [...CampaignsFixture.Launch.Codes, { Code: 'VIP', MaxUses: 5, Uses: 0, ExpiresAt: '2027-01-31T00:00:00.000Z' }],
        })
        launch.NewCode = 'VIP'
        launch.NewMaxUses = '5'
        launch.NewExpiresAt = '2027-01-31'
        launch.AddCodeCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, '')
        assert.deepEqual(fx.Server.LastPost?.Body, { Code: 'VIP', MaxUses: 5, ExpiresAt: '2027-01-31T00:00:00.000Z' })
        assert.equal(launch.Codes.Count, 3)
        assert.equal(launch.NewCode, '')
    })

    it('Add code sends nulls for a blank cap and expiry', async () =>
    {
        const fx = new CampaignsFixture()
        const page = await fx.Page()
        fx.Server.Ok('POST', '/api/ledger/campaigns/launch/codes', CampaignsFixture.Launch)
        const launch = page.Campaigns.Get(0)!
        launch.NewCode = 'FREE'
        launch.AddCodeCommand.Execute()
        await Tick.Settle()
        assert.deepEqual(fx.Server.LastPost?.Body, { Code: 'FREE', MaxUses: null, ExpiresAt: null })
    })

    it('Add code refuses a bad cap or expiry without calling the server', async () =>
    {
        const fx = new CampaignsFixture()
        const page = await fx.Page()
        const launch = page.Campaigns.Get(0)!
        launch.AddCodeCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Enter the invitation code.')
        launch.NewCode = 'X'
        launch.NewMaxUses = '0'
        launch.AddCodeCommand.Execute()
        await Tick.Settle()
        assert.match(page.CommandErrorText, /Max uses/)
        launch.NewMaxUses = ''
        launch.NewExpiresAt = 'someday'
        launch.AddCodeCommand.Execute()
        await Tick.Settle()
        assert.match(page.CommandErrorText, /Expires at/)
        assert.equal(fx.Server.Posts.length, 0)
    })
    it('a campaign row built while the page was busy (the reload after Create) enables Add code once the page is idle', async () =>
    {
        const fx = new CampaignsFixture()
        const page = await fx.Page([])
        fx.Server.Ok('POST', '/api/ledger/campaigns', { CampaignId: 'spring', Name: 'Spring', CreatedAt: '2026-11-20T00:00:00Z', Codes: [] })
        fx.Server.Ok('GET', '/api/ledger/campaigns', { Campaigns: [{ CampaignId: 'spring', Name: 'Spring', CreatedAt: '2026-11-20T00:00:00Z', Codes: [] }] })
        let raised = 0
        page.Campaigns.Subscribe(() =>
        {
            const row = page.Campaigns.Get(0)
            if (row !== undefined)
            {
                assert.equal(row.AddCodeCommand.CanExecute(), false, 'built while Create runs')
                row.AddCodeCommand.AddCanExecuteChangedListener(() => { raised++ })
            }
        })
        page.NewCampaignId = 'spring'
        page.NewCampaignName = 'Spring'
        page.CreateCommand.Execute()
        await Tick.Settle()
        assert.equal(page.IsBusy, false)
        assert.equal(page.Campaigns.Get(0)?.AddCodeCommand.CanExecute(), true)
        assert.ok(raised > 0, 'the button bound to Add code hears that it may run now')
    })

    it('Create and Add code refuse ids that break the rule, saying the rule, without calling the server', async () =>
    {
        const fx = new CampaignsFixture()
        const page = await fx.Page()
        page.NewCampaignId = 'Launch Test'
        page.NewCampaignName = 'Launch'
        page.CreateCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Campaign id: use lowercase letters, digits and hyphens, starting and ending with a letter or digit (at most 63 characters), e.g. spring-2027.')
        const launch = page.Campaigns.Get(0)!
        launch.NewCode = 'NOT OK'
        launch.AddCodeCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Code: use letters, digits and hyphens (at most 64 characters), e.g. LAUNCH-2027.')
        assert.equal(fx.Server.Posts.length, 0)
        assert.match(page.CampaignIdHint, /lowercase letters, digits and hyphens/)
        assert.match(launch.CodeHint, /letters, digits and hyphens/)
    })
})
