import type { EntitlementLimits, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'

/** What the ledger last stated for a client: plan, state, limits and the statement version. `ContentKey` is the
 *  canonical form of everything a statement says besides its version and time, so a change is detected exactly. */
export class EntitlementRecord
{
    public constructor(
        public readonly ClientId: string,
        public readonly PlanId: string,
        public readonly State: EntitlementState,
        public readonly Limits: EntitlementLimits,
        public readonly Version: number,
        public readonly ContentKey: string,
        public readonly UpdatedAt: Date)
    {
    }
}

/** A plan staff granted a client without Paddle (an internal plan, later a free plan). */
export class GrantRecord
{
    public constructor(public readonly ClientId: string, public readonly PlanId: string, public readonly GrantedAt: Date)
    {
    }
}

/** A staff hold: the client is suspended whatever its plan says, until released. */
export class HoldRecord
{
    public constructor(public readonly ClientId: string, public readonly Reason: string, public readonly HeldAt: Date)
    {
    }
}
