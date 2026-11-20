/** Which Paddle entity a reference names. */
export enum PaymentReferenceKind
{
    Customer = 'customer',
    Subscription = 'subscription',
    Transaction = 'transaction',
    Price = 'price',
}

/** A Paddle id the ledger keeps for a client (never an amount), with the event it came from. */
export class PaymentReferenceRecord
{
    public static readonly Kinds: readonly PaymentReferenceKind[] = Object.values(PaymentReferenceKind)

    public constructor(
        public readonly ClientId: string,
        public readonly Kind: PaymentReferenceKind,
        public readonly PaddleId: string,
        public readonly EventType: string | null,
        public readonly RecordedAt: Date)
    {
    }
}
