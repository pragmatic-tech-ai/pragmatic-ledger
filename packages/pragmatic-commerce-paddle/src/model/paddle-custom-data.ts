/** The `custom_data` keys the ledger puts on a Paddle transaction (and Paddle copies to the subscription) to tie it back
 *  to the client, the tenant it bills, and the plan. */
export class PaddleCustomData
{
    public static readonly ClientIdKey = 'pragmatic_client_id'
    public static readonly TenantIdKey = 'pragmatic_tenant_id'
    public static readonly PlanIdKey = 'pragmatic_plan_id'

    /** The custom data for a checkout of `planId`, billing `tenantId` of `clientId` (one subscription per tenant under
     *  the client's single Paddle customer). */
    public static For(clientId: string, tenantId: string, planId: string): Readonly<Record<string, string>>
    {
        return { [PaddleCustomData.ClientIdKey]: clientId, [PaddleCustomData.TenantIdKey]: tenantId, [PaddleCustomData.PlanIdKey]: planId }
    }
}
