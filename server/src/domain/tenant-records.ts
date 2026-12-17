/** The commercial record of a tenant: a business a client owns, metered and billed on its own plan. The console owns
 *  tenant creation (it is the operational tenant's authority); the ledger opens this record when the console tells it
 *  to (RegisterTenant), and keys the tenant's subscription, grant, tenant-hold and entitlement by `TenantId`. The
 *  `ClientId` is the payer: the client whose Paddle customer bills every tenant of theirs. */
export class TenantRecord
{
    public constructor(
        public readonly TenantId: string,
        public readonly ClientId: string,
        public readonly Name: string,
        public readonly CreatedAt: Date)
    {
    }
}
