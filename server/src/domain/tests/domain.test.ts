import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { EntitlementLimits, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { ClientIdAllocator } from '../client-id-allocator.js'
import { EntitlementPolicy } from '../entitlement-policy.js'
import { InvitationCodeRecord } from '../campaign-records.js'
import { PlanRecord } from '../plan-record.js'
import { SubscriptionRecord } from '../subscription-record.js'
import { EntitlementRecord } from '../entitlement-record.js'

const At = new Date('2026-11-20T10:00:00.000Z')

class Fixtures
{
    public static Plan(id: string, price: string | null = 'pri_01hv8x29kz0t586xy6zn1a62ny'): PlanRecord
    {
        return new PlanRecord(id, 'Team', 'For teams', EntitlementLimits.Of({ tenants: 1, hives: 3 }), price, true, At)
    }

    public static Subscription(state: SubscriptionState, planId = 'team'): SubscriptionRecord
    {
        return new SubscriptionRecord('acme', 'acme', planId, state, 'sub_01hv8y5ehszzq0yv20ttx3166y', 'ctm_01hv8wt8nffez4p2t6typn4a5j', 'txn_01hv8wptq8987qeep44cyrewp9', null, null, null, At)
    }
}

describe('ClientIdAllocator', () =>
{
    it('derives a lowercase id from the name, dropping accents and punctuation', () =>
    {
        assert.equal(ClientIdAllocator.Base('Acme Ltd.'), 'acme-ltd')
        assert.equal(ClientIdAllocator.Base('  Zoë  & Søren  GmbH '), 'zoe-s-ren-gmbh')
        assert.equal(ClientIdAllocator.Base('!!!'), 'client')
    })

    it('caps the base at 40 characters without a trailing dash', () =>
    {
        const base = ClientIdAllocator.Base('a'.repeat(39) + ' bcd')
        assert.equal(base, 'a'.repeat(39))
    })

    it('numbers the candidates after the first', () =>
    {
        assert.equal(ClientIdAllocator.Candidate('acme', 1), 'acme')
        assert.equal(ClientIdAllocator.Candidate('acme', 2), 'acme-2')
    })
})

describe('InvitationCodeRecord', () =>
{
    it('accepts while uses remain and before expiry', () =>
    {
        const code = new InvitationCodeRecord('LAUNCH', 'launch', 2, 1, new Date('2026-12-01T00:00:00.000Z'), At)
        assert.equal(code.Accepts(At), true)
        assert.equal(new InvitationCodeRecord('LAUNCH', 'launch', 2, 2, null, At).Accepts(At), false)
        assert.equal(code.Accepts(new Date('2026-12-01T00:00:00.000Z')), false)
        assert.equal(new InvitationCodeRecord('OPEN', 'launch', null, 500, null, At).Accepts(At), true)
    })
})

describe('EntitlementPolicy', () =>
{
    const team = Fixtures.Plan('team')

    it('a subscription that is active, trialing or past due entitles with the plan limits', () =>
    {
        for (const state of [SubscriptionState.Active, SubscriptionState.Trialing, SubscriptionState.PastDue])
        {
            const terms = EntitlementPolicy.Derive({ Grant: null, Subscription: Fixtures.Subscription(state), SubscriptionPlan: team, Held: false, Current: null })
            assert.equal(terms?.State, EntitlementState.Active, state)
            assert.equal(terms?.PlanId, 'team')
            assert.deepEqual(terms?.Limits.ToJson(), { hives: 3, tenants: 1 })
        }
    })

    it('a paused or cancelled subscription suspends', () =>
    {
        for (const state of [SubscriptionState.Paused, SubscriptionState.Cancelled])
        {
            assert.equal(EntitlementPolicy.Derive({ Grant: null, Subscription: Fixtures.Subscription(state), SubscriptionPlan: team, Held: false, Current: null })?.State, EntitlementState.Suspended)
        }
    })

    it('a pending checkout entitles to nothing yet', () =>
    {
        assert.equal(EntitlementPolicy.Derive({ Grant: null, Subscription: Fixtures.Subscription(SubscriptionState.Pending), SubscriptionPlan: team, Held: false, Current: null }), null)
        assert.equal(EntitlementPolicy.Derive({ Grant: null, Subscription: null, SubscriptionPlan: null, Held: false, Current: null }), null)
    })

    it('a granted plan entitles without Paddle and wins over a subscription', () =>
    {
        const internal = new PlanRecord('internal', 'Internal', '', EntitlementLimits.Of({ tenants: 1000 }), null, false, At)
        const terms = EntitlementPolicy.Derive({ Grant: internal, Subscription: Fixtures.Subscription(SubscriptionState.Cancelled), SubscriptionPlan: team, Held: false, Current: null })
        assert.equal(terms?.PlanId, 'internal')
        assert.equal(terms?.State, EntitlementState.Active)
    })

    it('a staff hold suspends whatever the plan says', () =>
    {
        assert.equal(EntitlementPolicy.Derive({ Grant: null, Subscription: Fixtures.Subscription(SubscriptionState.Active), SubscriptionPlan: team, Held: true, Current: null })?.State, EntitlementState.Suspended)
    })

    it('an entitlement that loses its basis is kept, suspended', () =>
    {
        const current = new EntitlementRecord('acme', 'acme', 'team', EntitlementState.Active, EntitlementLimits.Of({ hives: 1 }), 3, 'k', At)
        const terms = EntitlementPolicy.Derive({ Grant: null, Subscription: null, SubscriptionPlan: null, Held: false, Current: current })
        assert.equal(terms?.State, EntitlementState.Suspended)
        assert.equal(terms?.PlanId, 'team')
    })

    it('a subscription whose plan the catalogue lacks entitles to nothing', () =>
    {
        assert.equal(EntitlementPolicy.Derive({ Grant: null, Subscription: Fixtures.Subscription(SubscriptionState.Active, 'gone'), SubscriptionPlan: null, Held: false, Current: null }), null)
    })
})
