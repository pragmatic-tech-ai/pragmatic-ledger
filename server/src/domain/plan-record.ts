import type { EntitlementLimits } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { PlanView } from '@pragmatic-tech-ai/pragmatic-ledger-contract'

/**
 * A plan of the catalogue: its limits and, when it is bought through Paddle, Paddle's price id. No amounts: a plan
 * without a price id is granted by staff (Pragmatic's internal plan, later free plans with a zero price). `Offered`
 * plans are listed to customers.
 */
export class PlanRecord
{
    public constructor(
        public readonly PlanId: string,
        public readonly Name: string,
        public readonly Description: string,
        public readonly Limits: EntitlementLimits,
        public readonly PaddlePriceId: string | null,
        public readonly Offered: boolean,
        public readonly UpdatedAt: Date)
    {
    }

    public get Purchasable(): boolean
    {
        return this.PaddlePriceId !== null
    }

    public ToView(): PlanView
    {
        return new PlanView(this.PlanId, this.Name, this.Description, this.Limits, this.PaddlePriceId)
    }
}
