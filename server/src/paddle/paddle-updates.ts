import { PaddleCustomData, PaddleSubscriptionStates, PaddleSubscriptionStatus } from '@pragmatic-tech-ai/pragmatic-commerce-paddle'
import type { PaddleSubscription, PaddleTransactionSummary } from '@pragmatic-tech-ai/pragmatic-commerce-paddle'
import type { SubscriptionUpdate, TransactionUpdate } from '../ledger/ledger-inputs.js'

/** Paddle's subscriptions and transactions in the ledger's terms. */
export class PaddleUpdates
{
    /** The update a subscription (from an event, or from Paddle's reply to our call) gives. A cancelled subscription
     *  cancels at the time Paddle cancelled it; a scheduled cancel at its effective time. */
    public static FromSubscription(subscription: PaddleSubscription, eventId: string | null, eventType: string, occurredAt: Date, fromReply = false): SubscriptionUpdate
    {
        const cancelled = subscription.Status === PaddleSubscriptionStatus.Canceled
        return {
            EventId: eventId,
            EventType: eventType,
            OccurredAt: occurredAt,
            PaddleSubscriptionId: subscription.Id,
            State: PaddleSubscriptionStates.SubscriptionStateOf(subscription.Status),
            PaddleCustomerId: subscription.CustomerId,
            PriceIds: subscription.PriceIds,
            CurrentPeriodEnd: subscription.CurrentPeriodEnd,
            CancelsAt: cancelled ? subscription.CanceledAt : subscription.ScheduledCancelAt,
            ClientIdHint: subscription.CustomData.get(PaddleCustomData.ClientIdKey) ?? null,
            TenantIdHint: subscription.CustomData.get(PaddleCustomData.TenantIdKey) ?? null,
            PlanIdHint: subscription.CustomData.get(PaddleCustomData.PlanIdKey) ?? null,
            TransactionId: subscription.TransactionId,
            FromReply: fromReply,
        }
    }

    public static FromTransaction(transaction: PaddleTransactionSummary, eventId: string, eventType: string, occurredAt: Date): TransactionUpdate
    {
        return {
            EventId: eventId,
            EventType: eventType,
            OccurredAt: occurredAt,
            TransactionId: transaction.Id,
            PaddleCustomerId: transaction.CustomerId,
            PaddleSubscriptionId: transaction.SubscriptionId,
            ClientIdHint: transaction.CustomData.get(PaddleCustomData.ClientIdKey) ?? null,
        }
    }
}
