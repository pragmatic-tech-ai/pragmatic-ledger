import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { AppHost, AppHostConfig, ProblemMapper, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { PaddleApiKey, PaddleClient, PaddleHttpMethod, PaddleWebhookSignature } from '@pragmatic-tech-ai/pragmatic-commerce-paddle'
import type { IPaddleHttp, PaddleHttpRequest, PaddleHttpResponse } from '@pragmatic-tech-ai/pragmatic-commerce-paddle'
import { ClientKind, EntitlementState } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { CancelWhen, RegisterClientRequest, SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { PaddleWebhookEndpoint } from '../paddle-webhook-endpoint.js'
import { PaddleBilling } from '../paddle-billing.js'
import { LedgerFixtures, LedgerHarness } from '../../tests/support/ledger-harness.js'

const Secret = 'pdl_ntfset_01hv8x2b4h7ty2ar1ahq1p5bmn_secret'

class Webhook
{
    public static Sign(body: string, at: Date = new Date()): string
    {
        const ts = Math.floor(at.getTime() / 1000)
        return 'ts=' + ts + ';h1=' + createHmac('sha256', Secret).update(ts + ':' + body).digest('hex')
    }

    public static Subscription(eventId: string, type: string, status: string, occurredAt: string, extra: Record<string, unknown> = {}): string
    {
        return JSON.stringify({
            event_id: eventId,
            event_type: type,
            occurred_at: occurredAt,
            notification_id: 'ntf_01hv8x2af1xdwv2vkzqj4qb8yn',
            data: {
                id: LedgerFixtures.SubscriptionId,
                status,
                customer_id: LedgerFixtures.CustomerId,
                transaction_id: LedgerFixtures.TransactionId,
                current_billing_period: { starts_at: '2026-11-20T10:00:00.000Z', ends_at: '2026-12-20T10:00:00.000Z' },
                scheduled_change: null,
                canceled_at: null,
                items: [{ status: 'active', quantity: 1, price: { id: LedgerFixtures.PriceId, product_id: 'pro_01gsz4t5hdjse780zja8vvr7jg' } }],
                custom_data: { pragmatic_client_id: 'acme', pragmatic_plan_id: 'team' },
                ...extra,
            },
        })
    }
}

/** Paddle's API as a recording: answers the one call the test expects. */
class OneReplyHttp implements IPaddleHttp
{
    public readonly Requests: PaddleHttpRequest[] = []

    public constructor(private readonly reply: PaddleHttpResponse)
    {
    }

    public async Send(request: PaddleHttpRequest): Promise<PaddleHttpResponse>
    {
        this.Requests.push(request)
        return this.reply
    }
}

describe('Paddle webhook (its own listener)', () =>
{
    let h: LedgerHarness
    let host: AppHost
    let url: string

    beforeEach(async () =>
    {
        h = await (await LedgerHarness.Create()).WithTeamPlan()
        await h.Service.RegisterClient(LedgerFixtures.Customer(), new RegisterClientRequest(ClientKind.Organisation, 'Acme'))
        await h.Service.RegisterTenant('acme', 'acme', 'Acme')
        const routes = new PaddleWebhookEndpoint(new PaddleWebhookSignature(Secret), h.Service).MountOn(new RouteTable())
        host = new AppHost(new AppHostConfig(), { Routes: routes, Problems: new ProblemMapper(() => undefined) })
        await host.Listen(0, '127.0.0.1')
        url = 'http://127.0.0.1:' + host.Address().port + PaddleWebhookEndpoint.Path
    })

    afterEach(async () => await host.Close())

    const Post = async (body: string, signature: string | undefined): Promise<{ Status: number, Json: Record<string, unknown> }> =>
    {
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        if (signature !== undefined)
        {
            headers['paddle-signature'] = signature
        }
        const response = await fetch(url, { method: 'POST', headers, body })
        return { Status: response.status, Json: await response.json() as Record<string, unknown> }
    }

    it('a signed subscription event entitles the client', async () =>
    {
        const body = Webhook.Subscription('evt_01hv8x2acma2gz3he5gxv1fxhz', 'subscription.created', 'active', '2026-11-20T10:05:00.000Z')
        const answer = await Post(body, Webhook.Sign(body))
        assert.equal(answer.Status, 200)
        assert.equal(answer.Json.Outcome, 'applied')
        const tenant = (await h.Service.Detail('acme')).Tenants[0]
        assert.equal(tenant?.Subscription?.State, SubscriptionState.Active)
        assert.equal(tenant?.Subscription?.PlanId, 'team')
        assert.equal(tenant?.Subscription?.CurrentPeriodEnd?.toISOString(), '2026-12-20T10:00:00.000Z')
        assert.equal(tenant?.Entitlement?.State, EntitlementState.Active)
    })

    it('maps a new subscription to the tenant its checkout named, not the primary', async () =>
    {
        await h.Service.RegisterTenant('acme', 'acme-eu', 'Acme EU')
        const body = Webhook.Subscription('evt_01hv8x2acma2gz3he5gxv1fxc1', 'subscription.created', 'active', '2026-11-20T10:05:00.000Z', {
            id: 'sub_01hv8x29kz0t586xy6zn1a62ee',
            transaction_id: null,
            custom_data: { pragmatic_client_id: 'acme', pragmatic_tenant_id: 'acme-eu', pragmatic_plan_id: 'team' },
        })
        assert.equal((await Post(body, Webhook.Sign(body))).Json.Outcome, 'applied')
        const tenants = (await h.Service.Detail('acme')).Tenants
        assert.equal(tenants.find(t => t.Tenant.TenantId === 'acme-eu')?.Subscription?.State, SubscriptionState.Active)
        assert.equal(tenants.find(t => t.Tenant.TenantId === 'acme')?.Subscription, null)
    })

    it('a signed simulated event (ntfsimevt_ id) is accepted', async () =>
    {
        const body = Webhook.Subscription('ntfsimevt_01hv8x2acma2gz3he5gxv1fxhz', 'subscription.created', 'active', '2026-11-20T10:05:00.000Z')
        const answer = await Post(body, Webhook.Sign(body))
        assert.equal(answer.Status, 200)
        assert.equal(answer.Json.Outcome, 'applied')
    })

    it('refuses an unsigned, a wrongly signed, a tampered and a stale delivery', async () =>
    {
        const body = Webhook.Subscription('evt_01hv8x2acma2gz3he5gxv1fxhz', 'subscription.created', 'active', '2026-11-20T10:05:00.000Z')
        assert.equal((await Post(body, undefined)).Status, 401)
        assert.equal((await Post(body, 'ts=1;h1=00')).Status, 401)
        assert.equal((await Post(body.replace('acme', 'evil'), Webhook.Sign(body))).Status, 401)
        const stale = await Post(body, Webhook.Sign(body, new Date(Date.now() - 60_000)))
        assert.equal(stale.Status, 401)
        assert.equal(stale.Json.code, 'invalid-signature')
        assert.equal((await h.Service.Detail('acme')).Tenants[0]?.Subscription, null)
    })

    it('a signed body that is not an event is 400; a redelivery and an event of nobody are ignored', async () =>
    {
        assert.equal((await Post('{"hello":1}', Webhook.Sign('{"hello":1}'))).Status, 400)
        const body = Webhook.Subscription('evt_01hv8x2acma2gz3he5gxv1fxhz', 'subscription.created', 'active', '2026-11-20T10:05:00.000Z')
        assert.equal((await Post(body, Webhook.Sign(body))).Json.Outcome, 'applied')
        assert.equal((await Post(body, Webhook.Sign(body))).Json.Outcome, 'ignored')
        const nobody = Webhook.Subscription('evt_01hv8x2acma2gz3he5gxv1fxh9', 'subscription.created', 'active', '2026-11-20T10:06:00.000Z', { id: 'sub_01hv8x29kz0t586xy6zn1a6299', transaction_id: null, custom_data: null })
        assert.equal((await Post(nobody, Webhook.Sign(nobody))).Json.Outcome, 'ignored')
    })

    it('a past-due event keeps the entitlement; a cancel event suspends it', async () =>
    {
        const created = Webhook.Subscription('evt_01hv8x2acma2gz3he5gxv1fxh1', 'subscription.created', 'active', '2026-11-20T10:05:00.000Z')
        await Post(created, Webhook.Sign(created))
        const pastDue = Webhook.Subscription('evt_01hv8x2acma2gz3he5gxv1fxh2', 'subscription.past_due', 'past_due', '2026-12-20T10:05:00.000Z')
        await Post(pastDue, Webhook.Sign(pastDue))
        assert.equal((await h.Service.Detail('acme')).Tenants[0]?.Entitlement?.State, EntitlementState.Active)
        const canceled = Webhook.Subscription('evt_01hv8x2acma2gz3he5gxv1fxh3', 'subscription.canceled', 'canceled', '2026-12-27T10:05:00.000Z', { canceled_at: '2026-12-27T10:05:00.000Z' })
        await Post(canceled, Webhook.Sign(canceled))
        const tenant = (await h.Service.Detail('acme')).Tenants[0]
        assert.equal(tenant?.Subscription?.State, SubscriptionState.Cancelled)
        assert.equal(tenant?.Subscription?.CancelsAt?.toISOString(), '2026-12-27T10:05:00.000Z')
        assert.equal(tenant?.Entitlement?.State, EntitlementState.Suspended)
    })

    it('a completed transaction keeps its reference', async () =>
    {
        const created = Webhook.Subscription('evt_01hv8x2acma2gz3he5gxv1fxh1', 'subscription.created', 'active', '2026-11-20T10:05:00.000Z')
        await Post(created, Webhook.Sign(created))
        const body = JSON.stringify({ event_id: 'evt_01hv8x2acma2gz3he5gxv1fxh7', event_type: 'transaction.completed', occurred_at: '2026-11-20T10:05:01.000Z', data: { id: 'txn_01hv8wptq8987qeep44cyrew77', status: 'completed', customer_id: LedgerFixtures.CustomerId, subscription_id: LedgerFixtures.SubscriptionId, custom_data: null } })
        assert.equal((await Post(body, Webhook.Sign(body))).Json.Outcome, 'applied')
        assert.ok((await h.Service.Detail('acme')).References.some(r => r.PaddleId === 'txn_01hv8wptq8987qeep44cyrew77'))
    })
})

describe('PaddleBilling', () =>
{
    it('opens a checkout as a transaction carrying the client and plan, and reads its reference', async () =>
    {
        const http = new OneReplyHttp({ Status: 201, Body: JSON.stringify({ data: { id: LedgerFixtures.TransactionId, status: 'ready', customer_id: null, checkout: { url: 'https://pay.example/checkout?_ptxn=txn' }, items: [] }, meta: { request_id: 'r' } }) })
        const billing = new PaddleBilling(new PaddleClient('https://sandbox-api.paddle.com', PaddleApiKey.FromValue('pdl_sdbx_apikey_test'), http))
        const started = await billing.StartCheckout('acme', 'acme-eu', 'team', LedgerFixtures.PriceId, null)
        assert.equal(started.TransactionId, LedgerFixtures.TransactionId)
        assert.equal(started.CheckoutUrl, 'https://pay.example/checkout?_ptxn=txn')
        const request = http.Requests[0] as PaddleHttpRequest
        assert.equal(request.Method, PaddleHttpMethod.Post)
        assert.ok(request.Url.endsWith('/transactions'))
        const sent = JSON.parse(request.Body ?? '{}') as { custom_data: Record<string, string>, items: { price_id: string }[] }
        assert.deepEqual(sent.custom_data, { pragmatic_client_id: 'acme', pragmatic_tenant_id: 'acme-eu', pragmatic_plan_id: 'team' })
        assert.equal(sent.items[0]?.price_id, LedgerFixtures.PriceId)
    })

    it('cancels at the next billing period and reads the scheduled cancel back', async () =>
    {
        const reply = { data: { id: LedgerFixtures.SubscriptionId, status: 'active', customer_id: LedgerFixtures.CustomerId, current_billing_period: { starts_at: '2026-11-20T10:00:00.000Z', ends_at: '2026-12-20T10:00:00.000Z' }, scheduled_change: { action: 'cancel', effective_at: '2026-12-20T10:00:00.000Z', resume_at: null }, canceled_at: null, items: [{ price: { id: LedgerFixtures.PriceId } }], custom_data: { pragmatic_client_id: 'acme' } }, meta: { request_id: 'r' } }
        const http = new OneReplyHttp({ Status: 200, Body: JSON.stringify(reply) })
        const update = await new PaddleBilling(new PaddleClient('https://sandbox-api.paddle.com', PaddleApiKey.FromValue('pdl_sdbx_apikey_test'), http)).Cancel(LedgerFixtures.SubscriptionId, CancelWhen.PeriodEnd)
        assert.equal(JSON.parse(http.Requests[0]?.Body ?? '{}').effective_from, 'next_billing_period')
        assert.equal(update.State, SubscriptionState.Active)
        assert.equal(update.CancelsAt?.toISOString(), '2026-12-20T10:00:00.000Z')
        assert.equal(update.FromReply, true)
        assert.equal(update.ClientIdHint, 'acme')
    })
})
