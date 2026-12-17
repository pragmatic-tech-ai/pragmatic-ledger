import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PaddleSubscription, PaddleSubscriptionStatus } from '../model/paddle-subscription.js'
import { PaddleTransaction } from '../model/paddle-transaction.js'
import { PaddleTransactionSummary } from '../model/paddle-transaction-summary.js'
import { PaddleProduct } from '../model/paddle-product.js'
import { PaddleCustomData } from '../model/paddle-custom-data.js'
import { PaddleDataError, PaddleEventError } from '../errors/paddle-event-error.js'
import { Fixtures } from './support/recorded-paddle-http.js'

class Copy
{
    public static Of(value: unknown): Record<string, unknown>
    {
        return JSON.parse(JSON.stringify(value)) as Record<string, unknown>
    }
}

describe('PaddleSubscription.Parse', () =>
{
    it('reads subscription.created with its transaction and custom data (string values only)', async () =>
    {
        const subscription = PaddleSubscription.Parse(await Fixtures.Data('subscription-created'))
        assert.equal(subscription.Id, 'sub_01hv8x29kz0t586xy6zn1a62ny')
        assert.equal(subscription.Status, PaddleSubscriptionStatus.Active)
        assert.equal(subscription.CustomerId, 'ctm_01hv6y1jedq4p1n0yqn5ba3ky4')
        assert.deepEqual(subscription.PriceIds, ['pri_01gsz8x8sawmvhz1pv30nge1ke'])
        assert.equal(subscription.CurrentPeriodEnd?.toISOString(), '2024-05-12T10:18:47.635Z')
        assert.equal(subscription.ScheduledCancelAt, null)
        assert.equal(subscription.CanceledAt, null)
        assert.equal(subscription.TransactionId, 'txn_01hv8wptq8987qeep44cyrewp9')
        assert.equal(subscription.CustomData.get(PaddleCustomData.ClientIdKey), 'acme')
        assert.equal(subscription.CustomData.get(PaddleCustomData.PlanIdKey), 'team')
        assert.equal(subscription.CustomData.has('seats'), false)
    })

    it('reads a scheduled cancellation from subscription.updated', async () =>
    {
        const subscription = PaddleSubscription.Parse(await Fixtures.Data('subscription-updated-scheduled-cancel'))
        assert.equal(subscription.ScheduledCancelAt?.toISOString(), '2024-05-12T10:18:47.635Z')
        assert.equal(subscription.TransactionId, null)
    })

    it('ignores a scheduled change that is not a cancellation', async () =>
    {
        const data = Copy.Of(await Fixtures.Data('subscription-updated-scheduled-cancel'))
        data.scheduled_change = { action: 'pause', effective_at: '2024-05-12T10:18:47.635628Z', resume_at: null }
        assert.equal(PaddleSubscription.Parse(data).ScheduledCancelAt, null)
    })

    it('reads subscription.canceled and subscription.past_due', async () =>
    {
        const canceled = PaddleSubscription.Parse(await Fixtures.Data('subscription-canceled'))
        assert.equal(canceled.Status, PaddleSubscriptionStatus.Canceled)
        assert.equal(canceled.CanceledAt?.toISOString(), '2024-05-12T10:18:47.635Z')
        assert.equal(canceled.CurrentPeriodEnd, null)
        const pastDue = PaddleSubscription.Parse(await Fixtures.Data('subscription-past-due'))
        assert.equal(pastDue.Status, PaddleSubscriptionStatus.PastDue)
        assert.equal(pastDue.CustomData.size, 0)
    })

    it('refuses malformed ids, unknown states, bad timestamps and non-objects', async () =>
    {
        const data = await Fixtures.Data('subscription-created')
        const broken: Array<(copy: Record<string, unknown>) => void> = [
            copy => { copy.id = 'sub_TOO-WEIRD' },
            copy => { copy.id = 7 },
            copy => { copy.status = 'unknown' },
            copy => { copy.customer_id = '../../admin' },
            copy => { copy.canceled_at = 'yesterday' },
            copy => { copy.items = 'none' },
            copy => { copy.items = [{ price: { id: 'nope' } }] },
            copy => { copy.transaction_id = 'txn/1' },
        ]
        for (const breakIt of broken)
        {
            const copy = Copy.Of(data)
            breakIt(copy)
            assert.throws(() => PaddleSubscription.Parse(copy), PaddleDataError)
        }
        assert.throws(() => PaddleSubscription.Parse(null), PaddleEventError)
        assert.throws(() => PaddleSubscription.Parse([]), PaddleDataError)
    })
})

describe('PaddleTransaction.Parse', () =>
{
    it('reads a created transaction with its checkout url', async () =>
    {
        const transaction = PaddleTransaction.Parse(await Fixtures.Data('create-transaction-reply'))
        assert.equal(transaction.Id, 'txn_01hv8wptq8987qeep44cyrewp9')
        assert.equal(transaction.Status, 'ready')
        assert.equal(transaction.CheckoutUrl, 'https://example.pragmatic-tech.ai/checkout?_ptxn=txn_01hv8wptq8987qeep44cyrewp9')
        assert.equal(transaction.CustomerId, null)
    })

    it('allows a missing checkout or a null url, refuses a non-https url', async () =>
    {
        const data = Copy.Of(await Fixtures.Data('create-transaction-reply'))
        data.checkout = null
        assert.equal(PaddleTransaction.Parse(data).CheckoutUrl, null)
        data.checkout = { url: null }
        assert.equal(PaddleTransaction.Parse(data).CheckoutUrl, null)
        data.checkout = { url: 'javascript:alert(1)' }
        assert.throws(() => PaddleTransaction.Parse(data), PaddleDataError)
        data.checkout = { url: 'https://example.com/' + 'a'.repeat(3000) }
        assert.throws(() => PaddleTransaction.Parse(data), PaddleDataError)
    })
})

describe('PaddleTransactionSummary.Parse', () =>
{
    it('reads transaction.completed', async () =>
    {
        const summary = PaddleTransactionSummary.Parse(await Fixtures.Data('transaction-completed'))
        assert.equal(summary.Id, 'txn_01hv8wptq8987qeep44cyrewp9')
        assert.equal(summary.Status, 'completed')
        assert.equal(summary.CustomerId, 'ctm_01hv6y1jedq4p1n0yqn5ba3ky4')
        assert.equal(summary.SubscriptionId, 'sub_01hv8x29kz0t586xy6zn1a62ny')
        assert.equal(summary.CustomData.get(PaddleCustomData.ClientIdKey), 'acme')
    })

    it('refuses a malformed subscription id', async () =>
    {
        const data = Copy.Of(await Fixtures.Data('transaction-completed'))
        data.subscription_id = 'sub_X'
        assert.throws(() => PaddleTransactionSummary.Parse(data), PaddleDataError)
    })
})

describe('PaddleProduct.Parse', () =>
{
    it('reads a product', async () =>
    {
        const products = await Fixtures.Data('products-list-reply') as unknown[]
        const product = PaddleProduct.Parse(products[0])
        assert.equal(product.Id, 'pro_01gsz4t5hdjse780zja8vvr7jg')
        assert.equal(product.Name, 'Pragmatic Team')
        assert.equal(product.Status, 'active')
    })
})

describe('PaddleCustomData', () =>
{
    it('names the ledger keys', () =>
    {
        assert.equal(PaddleCustomData.ClientIdKey, 'pragmatic_client_id')
        assert.equal(PaddleCustomData.TenantIdKey, 'pragmatic_tenant_id')
        assert.equal(PaddleCustomData.PlanIdKey, 'pragmatic_plan_id')
        assert.deepEqual(PaddleCustomData.For('acme', 'acme-eu', 'team'), { pragmatic_client_id: 'acme', pragmatic_tenant_id: 'acme-eu', pragmatic_plan_id: 'team' })
    })
})
