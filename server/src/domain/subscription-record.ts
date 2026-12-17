import { SubscriptionState, SubscriptionView } from '@pragmatic-tech-ai/pragmatic-ledger-contract'

/** A tenant's subscription as the ledger knows it from Paddle: plan, state and Paddle's references, never amounts.
 *  Keyed by `TenantId`; `ClientId` is the payer whose Paddle customer bills it. `LastEventAt` is when the newest
 *  Paddle event applied to it occurred (older events are ignored). */
export class SubscriptionRecord
{
    private static readonly LiveStates: ReadonlySet<SubscriptionState> = new Set([SubscriptionState.Trialing, SubscriptionState.Active, SubscriptionState.PastDue, SubscriptionState.Paused])

    public constructor(
        public readonly TenantId: string,
        public readonly ClientId: string,
        public readonly PlanId: string,
        public readonly State: SubscriptionState,
        public readonly PaddleSubscriptionId: string | null,
        public readonly PaddleCustomerId: string | null,
        public readonly PaddleTransactionId: string | null,
        public readonly CurrentPeriodEnd: Date | null,
        public readonly CancelsAt: Date | null,
        public readonly LastEventAt: Date | null,
        public readonly UpdatedAt: Date)
    {
    }

    /** A subscription that is running (or paused): a new checkout would buy a second one. */
    public get IsLive(): boolean
    {
        return SubscriptionRecord.LiveStates.has(this.State)
    }

    public ToView(): SubscriptionView
    {
        return new SubscriptionView(this.PlanId, this.State, this.PaddleSubscriptionId, this.CurrentPeriodEnd, this.CancelsAt)
    }
}
