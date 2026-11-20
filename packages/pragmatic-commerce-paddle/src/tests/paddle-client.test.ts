import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PaddleClient } from '../client/paddle-client.js'
import { PaddleApiKey } from '../auth/paddle-api-key.js'
import { PaddleApiError } from '../errors/paddle-api-error.js'
import { PaddleEnvironment } from '../paddle-environment.js'
import { PaddleHttpMethod } from '../http/paddle-http.js'
import { PaddleEffectiveFrom } from '../client/paddle-transaction-request.js'
import { PaddleSubscriptionStatus } from '../model/paddle-subscription.js'
import { FailingPaddleHttp, Fixtures, RecordedPaddleHttp } from './support/recorded-paddle-http.js'

describe('PaddleClient', () =>
{
    const secret = 'pdl_sdbx_apikey_01hsecretsecretsecret'
    const key = PaddleApiKey.FromValue(secret)
    const base = PaddleEnvironment.Sandbox as string
    const headers = { 'Authorization': 'Bearer ' + secret, 'Content-Type': 'application/json' }
    const subscriptionId = 'sub_01hv8x29kz0t586xy6zn1a62ny'

    class Errors
    {
        public static Is(status: number, code: string): (err: unknown) => boolean
        {
            return err =>
            {
                assert.ok(err instanceof PaddleApiError)
                assert.equal(err.Status, status)
                assert.equal(err.Code, code)
                assert.ok(!err.message.includes(secret))
                assert.ok(!err.message.includes('LEAKY-DETAIL'))
                assert.ok(err.message.includes(code))
                return true
            }
        }
    }

    it('creates a transaction for checkout', async () =>
    {
        const http = new RecordedPaddleHttp([{
            Method: PaddleHttpMethod.Post,
            Url: base + '/transactions',
            Headers: headers,
            Body: {
                items: [{ price_id: 'pri_01gsz8x8sawmvhz1pv30nge1ke', quantity: 1 }],
                custom_data: { pragmatic_client_id: 'acme', pragmatic_plan_id: 'team' },
                collection_mode: 'automatic',
            },
            Reply: { Status: 201, Body: await Fixtures.Text('create-transaction-reply') },
        }])
        const transaction = await new PaddleClient(base, key, http).CreateTransaction({
            PriceId: 'pri_01gsz8x8sawmvhz1pv30nge1ke',
            CustomData: { pragmatic_client_id: 'acme', pragmatic_plan_id: 'team' },
        })
        assert.equal(transaction.Id, 'txn_01hv8wptq8987qeep44cyrewp9')
        assert.ok(transaction.CheckoutUrl?.startsWith('https://'))
        http.AssertDone()
    })

    it('passes the customer and quantity when given', async () =>
    {
        const http = new RecordedPaddleHttp([{
            Method: PaddleHttpMethod.Post,
            Url: base + '/transactions',
            Body: {
                items: [{ price_id: 'pri_01gsz8x8sawmvhz1pv30nge1ke', quantity: 3 }],
                custom_data: {},
                customer_id: 'ctm_01hv6y1jedq4p1n0yqn5ba3ky4',
                collection_mode: 'automatic',
            },
            Reply: { Status: 201, Body: await Fixtures.Text('create-transaction-reply') },
        }])
        await new PaddleClient(base, key, http).CreateTransaction({ PriceId: 'pri_01gsz8x8sawmvhz1pv30nge1ke', Quantity: 3, CustomData: {}, CustomerId: 'ctm_01hv6y1jedq4p1n0yqn5ba3ky4' })
        http.AssertDone()
    })

    it('refuses a malformed price, customer or quantity before sending', async () =>
    {
        const http = new RecordedPaddleHttp([])
        const client = new PaddleClient(base, key, http)
        await assert.rejects(client.CreateTransaction({ PriceId: 'price-1', CustomData: {} }), Errors.Is(0, 'invalid-request'))
        await assert.rejects(client.CreateTransaction({ PriceId: 'pri_01gsz8x8sawmvhz1pv30nge1ke', CustomData: {}, CustomerId: 'x' }), Errors.Is(0, 'invalid-request'))
        await assert.rejects(client.CreateTransaction({ PriceId: 'pri_01gsz8x8sawmvhz1pv30nge1ke', CustomData: {}, Quantity: 0 }), Errors.Is(0, 'invalid-request'))
        await assert.rejects(client.CreateTransaction({ PriceId: 'pri_01gsz8x8sawmvhz1pv30nge1ke', CustomData: {}, Quantity: 1.5 }), Errors.Is(0, 'invalid-request'))
        assert.equal(http.Sent.length, 0)
    })

    it('gets a subscription', async () =>
    {
        const http = new RecordedPaddleHttp([{
            Method: PaddleHttpMethod.Get,
            Url: base + '/subscriptions/' + subscriptionId,
            Headers: headers,
            Reply: { Status: 200, Body: await Fixtures.Text('cancel-subscription-reply') },
        }])
        const subscription = await new PaddleClient(base, key, http).GetSubscription(subscriptionId)
        assert.equal(subscription.Id, subscriptionId)
        assert.equal(subscription.Status, PaddleSubscriptionStatus.Active)
        http.AssertDone()
    })

    it('cancels a subscription at the next billing period', async () =>
    {
        const http = new RecordedPaddleHttp([{
            Method: PaddleHttpMethod.Post,
            Url: base + '/subscriptions/' + subscriptionId + '/cancel',
            Headers: headers,
            Body: { effective_from: 'next_billing_period' },
            Reply: { Status: 200, Body: await Fixtures.Text('cancel-subscription-reply') },
        }])
        const subscription = await new PaddleClient(base, key, http).CancelSubscription(subscriptionId, PaddleEffectiveFrom.NextBillingPeriod)
        assert.equal(subscription.ScheduledCancelAt?.toISOString(), '2024-05-12T10:18:47.635Z')
        http.AssertDone()
    })

    it('refuses an id that would change the path before sending', async () =>
    {
        const http = new RecordedPaddleHttp([])
        const client = new PaddleClient(base, key, http)
        await assert.rejects(client.GetSubscription('../products'), Errors.Is(0, 'invalid-request'))
        await assert.rejects(client.CancelSubscription('sub_01hv8x29kz0t586xy6zn1a62ny?x=1', PaddleEffectiveFrom.Immediately), Errors.Is(0, 'invalid-request'))
        assert.equal(http.Sent.length, 0)
    })

    it('lists the first page of products', async () =>
    {
        const http = new RecordedPaddleHttp([{
            Method: PaddleHttpMethod.Get,
            Url: base + '/products',
            Headers: headers,
            Reply: { Status: 200, Body: await Fixtures.Text('products-list-reply') },
        }])
        const products = await new PaddleClient(base + '/', key, http).ListProducts()
        assert.deepEqual(products.map(product => product.Id), ['pro_01gsz4t5hdjse780zja8vvr7jg', 'pro_01gsz4vmqbjk3x4vvtafffd540'])
        http.AssertDone()
    })

    it('raises Paddle\'s error code without its detail', async () =>
    {
        const http = new RecordedPaddleHttp([{
            Method: PaddleHttpMethod.Get,
            Url: base + '/subscriptions/' + subscriptionId,
            Reply: { Status: 404, Body: await Fixtures.Text('error-envelope') },
        }])
        await assert.rejects(new PaddleClient(base, key, http).GetSubscription(subscriptionId), Errors.Is(404, 'not_found'))
    })

    it('answers invalid-response for an unreadable error, reply or data', async () =>
    {
        const replies = [
            { Status: 500, Body: '<html>LEAKY-DETAIL</html>' },
            { Status: 400, Body: JSON.stringify({ error: { code: 'LEAKY-DETAIL with spaces' } }) },
            { Status: 200, Body: 'LEAKY-DETAIL' },
            { Status: 200, Body: JSON.stringify({ meta: {} }) },
            { Status: 200, Body: JSON.stringify({ data: { id: 'LEAKY-DETAIL' } }) },
        ]
        for (const reply of replies)
        {
            const http = new RecordedPaddleHttp([{ Method: PaddleHttpMethod.Get, Url: base + '/subscriptions/' + subscriptionId, Reply: reply }])
            await assert.rejects(new PaddleClient(base, key, http).GetSubscription(subscriptionId), Errors.Is(reply.Status, 'invalid-response'))
        }
    })

    it('answers invalid-response when the product list is not a list', async () =>
    {
        const http = new RecordedPaddleHttp([{ Method: PaddleHttpMethod.Get, Url: base + '/products', Reply: { Status: 200, Body: JSON.stringify({ data: {} }) } }])
        await assert.rejects(new PaddleClient(base, key, http).ListProducts(), Errors.Is(200, 'invalid-response'))
    })

    it('passes a transport PaddleApiError through and maps any other failure to unavailable', async () =>
    {
        await assert.rejects(new PaddleClient(base, key, new FailingPaddleHttp(new PaddleApiError(0, 'unavailable'))).ListProducts(), Errors.Is(0, 'unavailable'))
        await assert.rejects(new PaddleClient(base, key, new FailingPaddleHttp(new Error('socket ' + secret))).ListProducts(), Errors.Is(0, 'unavailable'))
    })

    it('requires https except on the loopback host', () =>
    {
        assert.throws(() => new PaddleClient('http://api.paddle.com', key))
        assert.throws(() => new PaddleClient('ftp://api.paddle.com', key))
        assert.throws(() => new PaddleClient('not a url', key))
        assert.throws(() => new PaddleClient('https://api.paddle.com/?x=1', key))
        assert.doesNotThrow(() => new PaddleClient(PaddleEnvironment.Live, key))
        assert.doesNotThrow(() => new PaddleClient('http://127.0.0.1:8080', key))
        assert.doesNotThrow(() => new PaddleClient('http://localhost:8080', key))
    })
})
