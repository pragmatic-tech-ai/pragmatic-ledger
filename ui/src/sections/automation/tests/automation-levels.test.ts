import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AutomationLevels } from '../automation-levels.js'
import { LifetimeInputViewModel } from '../lifetime-input-view-model.js'

describe('AutomationLevels', () =>
{
    it('ranks None < Supervised < Autonomous', () =>
    {
        assert.ok(AutomationLevels.Rank(AutomationLevels.None) < AutomationLevels.Rank(AutomationLevels.Supervised))
        assert.ok(AutomationLevels.Rank(AutomationLevels.Supervised) < AutomationLevels.Rank(AutomationLevels.Autonomous))
    })

    it('offers only Default for a None ceiling (a lone level equals Default)', () =>
    {
        assert.deepEqual(AutomationLevels.SettingOptions('none').map(o => o.Value), [''])
    })

    it('offers Default plus the admitted levels for a Supervised ceiling', () =>
    {
        assert.deepEqual(AutomationLevels.SettingOptions('supervised').map(o => o.Value), ['', 'supervised', 'none'])
    })

    it('offers Default plus all levels for an Autonomous ceiling', () =>
    {
        assert.deepEqual(AutomationLevels.SettingOptions('autonomous').map(o => o.Value), ['', 'autonomous', 'supervised', 'none'])
    })

    it('offers the override levels at or below the ceiling, highest first', () =>
    {
        assert.deepEqual(AutomationLevels.PrincipalLevelOptions('supervised').map(o => o.Value), ['supervised', 'none'])
    })
})

describe('LifetimeInputViewModel', () =>
{
    const TicketMin = 5 * 60 * 1000
    const TicketMax = 7 * 24 * 60 * 60 * 1000

    it('builds from milliseconds, choosing the largest whole unit', () =>
    {
        const input = LifetimeInputViewModel.FromMs(TicketMin, TicketMax, 24 * 60 * 60 * 1000)
        assert.equal(input.Value, 1)
        assert.equal(input.Unit, LifetimeInputViewModel.Days)
        assert.equal(input.Ms, 24 * 60 * 60 * 1000)
        assert.equal(input.IsValid, true)
    })

    it('rejects a lifetime below the minimum, above the maximum, or non-numeric', () =>
    {
        const below = new LifetimeInputViewModel(TicketMin, TicketMax, 1, LifetimeInputViewModel.Minutes)
        assert.equal(below.IsValid, false)
        const above = new LifetimeInputViewModel(TicketMin, TicketMax, 8, LifetimeInputViewModel.Days)
        assert.equal(above.IsValid, false)
        const blank = new LifetimeInputViewModel(TicketMin, TicketMax)
        blank.ValueText = ''
        assert.equal(blank.IsValid, false)
    })
})
