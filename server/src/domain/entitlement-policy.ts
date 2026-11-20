import { EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { EntitlementLimits } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { PlanRecord } from './plan-record.js'
import type { SubscriptionRecord } from './subscription-record.js'
import type { EntitlementRecord } from './entitlement-record.js'

/** What a client is entitled to: a plan, a state, the plan's limits. */
export class EntitlementTerms
{
    public constructor(public readonly PlanId: string, public readonly State: EntitlementState, public readonly Limits: EntitlementLimits)
    {
    }
}

/** What the policy reads about one client. */
export interface EntitlementBasis
{
    /** The plan staff granted without Paddle, if any. */
    Grant: PlanRecord | null
    Subscription: SubscriptionRecord | null
    /** The plan the subscription is on (null when the catalogue no longer has it). */
    SubscriptionPlan: PlanRecord | null
    /** A staff hold is in place. */
    Held: boolean
    /** What was last stated. */
    Current: EntitlementRecord | null
}

/**
 * Derives a client's entitlement. A granted plan entitles (active) and wins over a subscription. Otherwise the
 * subscription decides: trialing, active and past due (Paddle's dunning) entitle; paused and cancelled suspend; a
 * pending checkout entitles to nothing yet. A staff hold suspends. An entitlement once stated is never withdrawn,
 * only suspended (the platform keeps the client record), so losing every basis keeps the last plan, suspended.
 */
export class EntitlementPolicy
{
    private static readonly SubscriptionStates: ReadonlyMap<SubscriptionState, EntitlementState | null> = new Map<SubscriptionState, EntitlementState | null>([
        [SubscriptionState.Pending, null],
        [SubscriptionState.Trialing, EntitlementState.Active],
        [SubscriptionState.Active, EntitlementState.Active],
        [SubscriptionState.PastDue, EntitlementState.Active],
        [SubscriptionState.Paused, EntitlementState.Suspended],
        [SubscriptionState.Cancelled, EntitlementState.Suspended],
    ])

    /** The entitlement state a subscription state gives (null: none yet). */
    public static StateOf(state: SubscriptionState): EntitlementState | null
    {
        return EntitlementPolicy.SubscriptionStates.get(state) ?? null
    }

    public static Derive(basis: EntitlementBasis): EntitlementTerms | null
    {
        const base = EntitlementPolicy.Base(basis)
        if (base === null)
        {
            return basis.Current === null ? null : new EntitlementTerms(basis.Current.PlanId, EntitlementState.Suspended, basis.Current.Limits)
        }
        return basis.Held ? new EntitlementTerms(base.PlanId, EntitlementState.Suspended, base.Limits) : base
    }

    private static Base(basis: EntitlementBasis): EntitlementTerms | null
    {
        if (basis.Grant !== null)
        {
            return new EntitlementTerms(basis.Grant.PlanId, EntitlementState.Active, basis.Grant.Limits)
        }
        const subscription = basis.Subscription
        const plan = basis.SubscriptionPlan
        if (subscription === null || plan === null || plan.PlanId !== subscription.PlanId)
        {
            return null
        }
        const state = EntitlementPolicy.StateOf(subscription.State)
        return state === null ? null : new EntitlementTerms(plan.PlanId, state, plan.Limits)
    }
}
