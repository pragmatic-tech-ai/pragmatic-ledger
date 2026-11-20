/** A transaction to create for Paddle.js checkout: one price, the ledger's custom data, optionally a known customer. */
export interface PaddleTransactionRequest
{
    PriceId: string
    /** Defaults to 1. */
    Quantity?: number
    CustomData: Readonly<Record<string, string>>
    CustomerId?: string | null
}

/** When a Paddle subscription cancellation takes effect. */
export enum PaddleEffectiveFrom
{
    NextBillingPeriod = 'next_billing_period',
    Immediately = 'immediately',
}
