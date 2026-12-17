import { EntitlementScope } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'

/** Where a statement stands in the outbox. */
export enum OutboxState
{
    Pending = 'pending',
    Delivered = 'delivered',
    /** A newer statement of the same scope subject was issued before this one went out; only the newest is sent. */
    Superseded = 'superseded',
}

/** One entitlement statement waiting for (or past) delivery to the platform admin console. A statement belongs to one
 *  commercial scope: a **client-scope** statement (`Scope === EntitlementScope.Client`, `ScopeId` a client id) or a
 *  **tenant-scope** statement (`Scope === EntitlementScope.Tenant`, `ScopeId` a tenant id). `Version` runs per scope
 *  subject, so the client scope and each tenant have independent version sequences. */
export class StatementOutboxEntry
{
    public static readonly States: readonly OutboxState[] = Object.values(OutboxState)
    public static readonly Scopes: readonly EntitlementScope[] = Object.values(EntitlementScope)

    public constructor(
        public readonly Scope: EntitlementScope,
        public readonly ScopeId: string,
        public readonly Version: number,
        public readonly StatementJson: string,
        public readonly State: OutboxState,
        public readonly CreatedAt: Date,
        public readonly DeliveredAt: Date | null,
        public readonly Attempts: number,
        public readonly LastError: string | null)
    {
    }
}
