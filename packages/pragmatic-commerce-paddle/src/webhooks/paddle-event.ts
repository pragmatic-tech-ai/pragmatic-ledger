import { PaddleEventError } from '../errors/paddle-event-error.js'
import { PaddleFields } from '../model/paddle-fields.js'

/** The Paddle event types the ledger handles. Other types still parse (EventType is a string) and are ignored. */
export enum PaddleEventType
{
    SubscriptionCreated = 'subscription.created',
    SubscriptionActivated = 'subscription.activated',
    SubscriptionUpdated = 'subscription.updated',
    SubscriptionTrialing = 'subscription.trialing',
    SubscriptionPastDue = 'subscription.past_due',
    SubscriptionPaused = 'subscription.paused',
    SubscriptionResumed = 'subscription.resumed',
    SubscriptionCanceled = 'subscription.canceled',
    SubscriptionImported = 'subscription.imported',
    TransactionCompleted = 'transaction.completed',
    TransactionPaid = 'transaction.paid',
}

/** A Paddle webhook notification's event envelope. Parse it only after the signature verified; `Data` is parsed by the
 *  model for the event's entity (PaddleSubscription, PaddleTransactionSummary). */
export class PaddleEvent
{
    private static readonly Field = { EventId: 'event_id', EventType: 'event_type', OccurredAt: 'occurred_at', Data: 'data' } as const
    private static readonly RootPath = 'event'
    private static readonly EventTypePattern = /^[a-z_]+(\.[a-z_]+)+$/
    private static readonly SubscriptionPrefix = 'subscription.'
    private static readonly TransactionPrefix = 'transaction.'
    private static readonly KnownTypes: readonly PaddleEventType[] = Object.values(PaddleEventType)

    public constructor(
        public readonly EventId: string,
        public readonly EventType: string,
        public readonly OccurredAt: Date,
        public readonly Data: unknown)
    {
    }

    public get IsSubscriptionEvent(): boolean
    {
        return this.EventType.startsWith(PaddleEvent.SubscriptionPrefix)
    }

    public get IsTransactionEvent(): boolean
    {
        return this.EventType.startsWith(PaddleEvent.TransactionPrefix)
    }

    /** The event type when it is one the ledger handles, else null. */
    public get KnownType(): PaddleEventType | null
    {
        return PaddleEvent.KnownTypes.find(type => type === this.EventType) ?? null
    }

    public static Parse(raw: string): PaddleEvent
    {
        const F = PaddleEvent.Field
        try
        {
            const json = JSON.parse(raw) as unknown
            const fields = PaddleFields.Of(json, PaddleEvent.RootPath)
            const eventType = fields.String(F.EventType)
            if (!PaddleEvent.EventTypePattern.test(eventType))
            {
                throw new PaddleEventError()
            }
            fields.Object(F.Data)
            return new PaddleEvent(fields.Id(F.EventId), eventType, fields.Timestamp(F.OccurredAt), (json as Record<string, unknown>)[F.Data])
        }
        catch
        {
            throw new PaddleEventError()
        }
    }
}
