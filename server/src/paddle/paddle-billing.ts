import { PaddleCustomData, PaddleEffectiveFrom } from '@pragmatic-tech-ai/pragmatic-commerce-paddle'
import type { PaddleClient } from '@pragmatic-tech-ai/pragmatic-commerce-paddle'
import { CancelWhen } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { CheckoutStarted, IBillingProvider, SubscriptionUpdate } from '../ledger/ledger-inputs.js'
import { PaddleUpdates } from './paddle-updates.js'

/**
 * The ledger's payment provider on Paddle Billing: a checkout is a Paddle transaction for the plan's price carrying
 * the client, the tenant it bills and the plan in its custom data (Paddle.js opens it; the subscription it creates
 * carries the same custom data back in the webhook), and a cancel is Paddle's subscription cancel.
 */
export class PaddleBilling implements IBillingProvider
{
    private static readonly Quantity = 1
    private static readonly CancelEventType = 'subscription.cancel-requested'

    public constructor(private readonly client: PaddleClient, private readonly now: () => Date = () => new Date())
    {
    }

    public async StartCheckout(clientId: string, tenantId: string, planId: string, priceId: string, paddleCustomerId: string | null): Promise<CheckoutStarted>
    {
        const transaction = await this.client.CreateTransaction({ PriceId: priceId, Quantity: PaddleBilling.Quantity, CustomData: PaddleCustomData.For(clientId, tenantId, planId), CustomerId: paddleCustomerId })
        return { TransactionId: transaction.Id, CheckoutUrl: transaction.CheckoutUrl, PaddleCustomerId: transaction.CustomerId }
    }

    public async Cancel(paddleSubscriptionId: string, when: CancelWhen): Promise<SubscriptionUpdate>
    {
        const effective = when === CancelWhen.Immediately ? PaddleEffectiveFrom.Immediately : PaddleEffectiveFrom.NextBillingPeriod
        const subscription = await this.client.CancelSubscription(paddleSubscriptionId, effective)
        return PaddleUpdates.FromSubscription(subscription, null, PaddleBilling.CancelEventType, this.now(), true)
    }
}
