import type { EntitlementLimits, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'

/** What the ledger last stated for a tenant: plan, state, limits and the statement version. Keyed by `TenantId`;
 *  `ClientId` is the owning client. `ContentKey` is the canonical form of everything a tenant-scope statement says
 *  besides its version and time, so a change is detected exactly. */
export class EntitlementRecord
{
    public constructor(
        public readonly TenantId: string,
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

/** A plan staff granted a tenant without Paddle (an internal plan, later a free plan). Keyed by `TenantId`;
 *  `ClientId` is the owning client. */
export class GrantRecord
{
    public constructor(public readonly TenantId: string, public readonly ClientId: string, public readonly PlanId: string, public readonly GrantedAt: Date)
    {
    }
}

/** A staff hold on one tenant: the tenant is suspended whatever its plan says, until released. Keyed by `TenantId`;
 *  `ClientId` is the owning client. A client-wide hold is a separate ClientHoldRecord (D4). */
export class HoldRecord
{
    public constructor(public readonly TenantId: string, public readonly ClientId: string, public readonly Reason: string, public readonly HeldAt: Date)
    {
    }
}
