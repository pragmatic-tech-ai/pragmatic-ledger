/** Where a statement stands in the outbox. */
export enum OutboxState
{
    Pending = 'pending',
    Delivered = 'delivered',
    /** A newer statement of the same client was issued before this one went out; only the newest is sent. */
    Superseded = 'superseded',
}

/** One entitlement statement waiting for (or past) delivery to the platform admin console. */
export class StatementOutboxEntry
{
    public static readonly States: readonly OutboxState[] = Object.values(OutboxState)

    public constructor(
        public readonly ClientId: string,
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
