import { PaddleFields } from './paddle-fields.js'

/** Paddle's subscription statuses. */
export enum PaddleSubscriptionStatus
{
    Active = 'active',
    Canceled = 'canceled',
    PastDue = 'past_due',
    Paused = 'paused',
    Trialing = 'trialing',
}

/** What the ledger reads of a Paddle subscription (an API reply's or a `subscription.*` event's `data`); no amounts. */
export class PaddleSubscription
{
    private static readonly Field = {
        Id: 'id',
        Status: 'status',
        CustomerId: 'customer_id',
        Items: 'items',
        Price: 'price',
        CurrentBillingPeriod: 'current_billing_period',
        EndsAt: 'ends_at',
        ScheduledChange: 'scheduled_change',
        Action: 'action',
        EffectiveAt: 'effective_at',
        CanceledAt: 'canceled_at',
        CustomData: 'custom_data',
        TransactionId: 'transaction_id',
    } as const
    private static readonly CancelAction = 'cancel'
    private static readonly Statuses: readonly PaddleSubscriptionStatus[] = Object.values(PaddleSubscriptionStatus)

    public constructor(
        public readonly Id: string,
        public readonly Status: PaddleSubscriptionStatus,
        public readonly CustomerId: string | null,
        public readonly PriceIds: readonly string[],
        public readonly CurrentPeriodEnd: Date | null,
        public readonly ScheduledCancelAt: Date | null,
        public readonly CanceledAt: Date | null,
        public readonly CustomData: ReadonlyMap<string, string>,
        public readonly TransactionId: string | null)
    {
    }

    public static Parse(data: unknown): PaddleSubscription
    {
        const F = PaddleSubscription.Field
        const fields = PaddleFields.Of(data)
        return new PaddleSubscription(
            fields.Id(F.Id),
            fields.Enum(F.Status, PaddleSubscription.Statuses),
            fields.NullableId(F.CustomerId),
            fields.Objects(F.Items).map(item => item.Object(F.Price).Id(F.Id)),
            fields.NullableObject(F.CurrentBillingPeriod)?.NullableTimestamp(F.EndsAt) ?? null,
            PaddleSubscription.ScheduledCancelOf(fields.NullableObject(F.ScheduledChange)),
            fields.NullableTimestamp(F.CanceledAt),
            fields.StringMap(F.CustomData),
            fields.NullableId(F.TransactionId))
    }

    private static ScheduledCancelOf(change: PaddleFields | null): Date | null
    {
        const F = PaddleSubscription.Field
        if (change === null || change.String(F.Action) !== PaddleSubscription.CancelAction)
        {
            return null
        }
        return change.Timestamp(F.EffectiveAt)
    }
}
