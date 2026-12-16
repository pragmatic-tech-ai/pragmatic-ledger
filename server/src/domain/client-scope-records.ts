import type { EntitlementLimits, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'

/** A client-wide cap on how many tenants the client may own (D2). It is not a tenant plan limit: it gates
 *  `create-tenant` at the client scope, while each tenant's own plan carries its `hives`/`verified-domains` budget. */
export class ClientCapRecord
{
    public constructor(public readonly ClientId: string, public readonly Tenants: number, public readonly UpdatedAt: Date)
    {
    }
}

/** A staff hold on the whole client (D4): the account-wide kill switch. While it is in place the client is suspended
 *  and the console cascades that to every tenant of the client. Distinct from a tenant-hold, which suspends one
 *  tenant. */
export class ClientHoldRecord
{
    public constructor(public readonly ClientId: string, public readonly Reason: string, public readonly HeldAt: Date)
    {
    }
}

/** What the ledger last stated at the client scope: the client's state (active, or suspended by a client-hold) and
 *  its `tenants` cap, with the statement version. `ContentKey` is the canonical form of everything the client-scope
 *  statement says besides its version and time, so a change is detected exactly. No plan: a plan is a tenant concept. */
export class ClientEntitlementRecord
{
    public constructor(
        public readonly ClientId: string,
        public readonly State: EntitlementState,
        public readonly Limits: EntitlementLimits,
        public readonly Version: number,
        public readonly ContentKey: string,
        public readonly UpdatedAt: Date)
    {
    }
}
