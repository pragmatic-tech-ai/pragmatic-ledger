import { SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { PaddleSubscriptionStatus } from '../model/paddle-subscription.js'

/** Paddle's subscription status to the ledger's subscription state. */
export class PaddleSubscriptionStates
{
    private static readonly Table: ReadonlyMap<PaddleSubscriptionStatus, SubscriptionState> = new Map<PaddleSubscriptionStatus, SubscriptionState>([
        [PaddleSubscriptionStatus.Active, SubscriptionState.Active],
        [PaddleSubscriptionStatus.Trialing, SubscriptionState.Trialing],
        [PaddleSubscriptionStatus.PastDue, SubscriptionState.PastDue],
        [PaddleSubscriptionStatus.Paused, SubscriptionState.Paused],
        [PaddleSubscriptionStatus.Canceled, SubscriptionState.Cancelled],
    ])

    public static SubscriptionStateOf(status: PaddleSubscriptionStatus): SubscriptionState
    {
        return PaddleSubscriptionStates.Table.get(status) as SubscriptionState
    }
}
