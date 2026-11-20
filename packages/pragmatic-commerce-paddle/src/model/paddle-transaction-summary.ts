import { PaddleFields } from './paddle-fields.js'

/** What the ledger reads of a `transaction.*` event: which customer and subscription it paid for, and its custom data. */
export class PaddleTransactionSummary
{
    private static readonly Field = { Id: 'id', Status: 'status', CustomerId: 'customer_id', SubscriptionId: 'subscription_id', CustomData: 'custom_data' } as const

    public constructor(
        public readonly Id: string,
        public readonly Status: string,
        public readonly CustomerId: string | null,
        public readonly SubscriptionId: string | null,
        public readonly CustomData: ReadonlyMap<string, string>)
    {
    }

    public static Parse(data: unknown): PaddleTransactionSummary
    {
        const F = PaddleTransactionSummary.Field
        const fields = PaddleFields.Of(data)
        return new PaddleTransactionSummary(
            fields.Id(F.Id),
            fields.String(F.Status),
            fields.NullableId(F.CustomerId),
            fields.NullableId(F.SubscriptionId),
            fields.StringMap(F.CustomData))
    }
}
