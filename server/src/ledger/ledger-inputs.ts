import type { SubscriptionState, CancelWhen } from '@pragmatic-tech-ai/pragmatic-ledger-contract'

/** What a payment provider event (or reply) says about a subscription, in the ledger's terms. */
export interface SubscriptionUpdate
{
    EventId: string | null
    EventType: string
    OccurredAt: Date
    PaddleSubscriptionId: string
    State: SubscriptionState
    PaddleCustomerId: string | null
    /** The prices the subscription bills (the plan is the one whose price is among them). */
    PriceIds: readonly string[]
    CurrentPeriodEnd: Date | null
    CancelsAt: Date | null
    /** The client, tenant and plan the checkout carried in its custom data, when present. */
    ClientIdHint: string | null
    TenantIdHint: string | null
    PlanIdHint: string | null
    /** The transaction that created the subscription, when the event says. */
    TransactionId: string | null
    /** Read from Paddle's reply to our own call (a cancel), not from an event: applied whatever the order, and it does
     *  not move the event clock, so the webhook events that follow still apply. */
    FromReply?: boolean
}

/** What a payment provider event says about a transaction. */
export interface TransactionUpdate
{
    EventId: string
    EventType: string
    OccurredAt: Date
    TransactionId: string
    PaddleCustomerId: string | null
    PaddleSubscriptionId: string | null
    ClientIdHint: string | null
}

/** A checkout the provider opened. */
export interface CheckoutStarted
{
    TransactionId: string
    CheckoutUrl: string | null
    PaddleCustomerId: string | null
}

/** The payment provider as the ledger uses it (Paddle; tests use a fake). */
export interface IBillingProvider
{
    StartCheckout(clientId: string, tenantId: string, planId: string, priceId: string, paddleCustomerId: string | null): Promise<CheckoutStarted>
    Cancel(paddleSubscriptionId: string, when: CancelWhen): Promise<SubscriptionUpdate>
}

/** Told when statements wait in the outbox (the dispatcher). */
export interface IOutboxNotifier
{
    Notify(): void
}
