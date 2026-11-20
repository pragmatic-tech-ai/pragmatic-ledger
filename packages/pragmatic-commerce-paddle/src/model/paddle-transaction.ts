import { PaddleFields } from './paddle-fields.js'

/** A transaction created for Paddle.js checkout: its id (what Paddle.js opens) and, when the account has a default
 *  payment link, the hosted checkout url. */
export class PaddleTransaction
{
    private static readonly Field = { Id: 'id', Status: 'status', Checkout: 'checkout', Url: 'url', CustomerId: 'customer_id' } as const

    public constructor(
        public readonly Id: string,
        public readonly Status: string,
        public readonly CheckoutUrl: string | null,
        public readonly CustomerId: string | null)
    {
    }

    public static Parse(data: unknown): PaddleTransaction
    {
        const F = PaddleTransaction.Field
        const fields = PaddleFields.Of(data)
        return new PaddleTransaction(
            fields.Id(F.Id),
            fields.String(F.Status),
            fields.NullableObject(F.Checkout)?.NullableUrl(F.Url) ?? null,
            fields.NullableId(F.CustomerId))
    }
}
