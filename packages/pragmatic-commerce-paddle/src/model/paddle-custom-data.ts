/** The `custom_data` keys the ledger puts on a Paddle transaction (and Paddle copies to the subscription) to tie it back
 *  to the client and plan. */
export class PaddleCustomData
{
    public static readonly ClientIdKey = 'pragmatic_client_id'
    public static readonly PlanIdKey = 'pragmatic_plan_id'

    /** The custom data for a checkout of `planId` by `clientId`. */
    public static For(clientId: string, planId: string): Readonly<Record<string, string>>
    {
        return { [PaddleCustomData.ClientIdKey]: clientId, [PaddleCustomData.PlanIdKey]: planId }
    }
}
