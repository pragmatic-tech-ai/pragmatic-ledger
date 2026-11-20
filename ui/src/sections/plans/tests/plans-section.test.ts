import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PageState } from '../../../shell/page-view-model.js'
import { FakeLedgerServer, Samples, TestPageHost, Tick } from '../../../tests/ledger-test-fixtures.js'
import { PlanLimitsText } from '../plan-limits-text.js'
import { PlansPageViewModel } from '../plans-page-view-model.js'

class PlansFixture
{
    public readonly Server = new FakeLedgerServer()
    public readonly Host = new TestPageHost(this.Server)

    public async Page(plans: unknown = Samples.Plans()): Promise<PlansPageViewModel>
    {
        this.Server.Ok('GET', '/api/ledger/plans', plans)
        const page = new PlansPageViewModel(this.Host)
        await page.Refresh()
        return page
    }
}

describe('PlanLimitsText', () =>
{
    it('parses name=integer lines, skipping blanks', () =>
    {
        assert.deepEqual(PlanLimitsText.Parse('seats=5\n\n  projects = 10 \r\nstorage.gb=-1'), { seats: 5, projects: 10, 'storage.gb': -1 })
        assert.deepEqual(PlanLimitsText.Parse(''), {})
    })

    it('names the first bad or duplicate line', () =>
    {
        assert.throws(() => PlanLimitsText.Parse('seats=5\nprojects=ten'), /Limits line 2: expected name=integer, got "projects=ten"/)
        assert.throws(() => PlanLimitsText.Parse('seats=5\nseats=6'), /Limits line 2: duplicate limit "seats"/)
        assert.throws(() => PlanLimitsText.Parse('seats=1.5'), /Limits line 1/)
    })
})

describe('Plans page', () =>
{
    it('lists the catalogue', async () =>
    {
        const fx = new PlansFixture()
        const page = await fx.Page()
        assert.equal(page.State, PageState.Populated)
        assert.equal(page.Rows.Count, 2)
        assert.equal(page.Rows.Get(0)?.OfferedLabel, 'Offered')
        assert.equal(page.Rows.Get(0)?.LimitsText, 'seats=5')
        assert.equal(page.Rows.Get(1)?.OfferedLabel, 'Grant only')
        assert.equal(page.Rows.Get(1)?.PaddlePriceLabel, '-')
        assert.equal(page.Rows.Get(1)?.Description, '-')
    })

    it('no plans -> Empty; a failure -> Error', async () =>
    {
        const empty = await new PlansFixture().Page({ Plans: [] })
        assert.equal(empty.State, PageState.Empty)
        const fx = new PlansFixture()
        fx.Server.Fail('GET', '/api/ledger/plans', 403, 'Staff only')
        const page = new PlansPageViewModel(fx.Host)
        await page.Refresh()
        assert.equal(page.State, PageState.Error)
        assert.equal(page.ErrorText, 'Staff only')
    })

    it('Edit loads a plan into the editor; New clears it', async () =>
    {
        const fx = new PlansFixture()
        const page = await fx.Page()
        page.Rows.Get(0)?.EditCommand.Execute()
        assert.equal(page.PlanId, 'team')
        assert.equal(page.Limits, 'seats=5')
        assert.equal(page.PaddlePriceId, 'pri_1')
        assert.equal(page.Offered, true)
        page.NewCommand.Execute()
        assert.equal(page.PlanId, '')
        assert.equal(page.Offered, false)
    })

    it('Save posts the plan with parsed limits and a null price when blank, then reloads', async () =>
    {
        const fx = new PlansFixture()
        const page = await fx.Page()
        const saved = { PlanId: 'pro', Name: 'Pro', Description: 'More', Limits: { seats: 20, projects: 5 }, PaddlePriceId: null, Offered: false }
        fx.Server.Ok('POST', '/api/ledger/plans', saved)
        page.PlanId = 'pro'
        page.Name = 'Pro'
        page.Description = 'More'
        page.Limits = 'seats=20\nprojects=5'
        page.PaddlePriceId = '  '
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, '')
        assert.deepEqual(fx.Server.LastPost?.Body, saved)
        assert.equal(page.SavedNotice, 'Saved plan pro')
        assert.equal(fx.Server.Requests.filter(r => r.Method === 'GET').length, 2)
    })

    it('Save refuses bad limits and missing id or name without calling the server', async () =>
    {
        const fx = new PlansFixture()
        const page = await fx.Page()
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Enter the plan id and name.')
        page.PlanId = 'x'
        page.Name = 'X'
        page.Limits = 'seats'
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.match(page.CommandErrorText, /Limits line 1/)
        assert.equal(fx.Server.Posts.length, 0)
    })
    it('Save refuses a plan id that breaks the rule, saying the rule, and shows the rule as a hint', async () =>
    {
        const fx = new PlansFixture()
        const page = await fx.Page()
        page.PlanId = 'Gold Plan'
        page.Name = 'Gold'
        page.SaveCommand.Execute()
        await Tick.Settle()
        assert.equal(page.CommandErrorText, 'Plan id: use lowercase letters, digits and hyphens, starting and ending with a letter or digit (at most 63 characters), e.g. spring-2027.')
        assert.match(page.PlanIdHint, /lowercase letters, digits and hyphens/)
        assert.equal(fx.Server.Posts.length, 0)
    })
})
