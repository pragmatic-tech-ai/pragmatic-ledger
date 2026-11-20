import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PaddleEvent, PaddleEventType } from '../webhooks/paddle-event.js'
import { PaddleEventError } from '../errors/paddle-event-error.js'
import { PaddleSubscription } from '../model/paddle-subscription.js'
import { PaddleTransactionSummary } from '../model/paddle-transaction-summary.js'
import { Fixtures } from './support/recorded-paddle-http.js'

describe('PaddleEvent.Parse', () =>
{
    it('reads a subscription event', async () =>
    {
        const event = PaddleEvent.Parse(await Fixtures.Text('subscription-created'))
        assert.equal(event.EventId, 'evt_01hv8x2acma2gz3he5gxv1fxhz')
        assert.equal(event.EventType, PaddleEventType.SubscriptionCreated)
        assert.equal(event.OccurredAt.toISOString(), '2024-04-12T10:18:49.621Z')
        assert.equal(event.IsSubscriptionEvent, true)
        assert.equal(event.IsTransactionEvent, false)
        assert.equal(PaddleSubscription.Parse(event.Data).TransactionId, 'txn_01hv8wptq8987qeep44cyrewp9')
    })

    it('reads a transaction event', async () =>
    {
        const event = PaddleEvent.Parse(await Fixtures.Text('transaction-completed'))
        assert.equal(event.EventType, PaddleEventType.TransactionCompleted)
        assert.equal(event.IsTransactionEvent, true)
        assert.equal(event.IsSubscriptionEvent, false)
        assert.equal(PaddleTransactionSummary.Parse(event.Data).SubscriptionId, 'sub_01hv8x29kz0t586xy6zn1a62ny')
    })

    it('keeps an event type it does not know', async () =>
    {
        const json = await Fixtures.Json('transaction-completed')
        json.event_type = 'address.created'
        const event = PaddleEvent.Parse(JSON.stringify(json))
        assert.equal(event.EventType, 'address.created')
        assert.equal(event.IsSubscriptionEvent, false)
        assert.equal(event.IsTransactionEvent, false)
    })

    it('refuses non-JSON or a missing field with a fixed message', async () =>
    {
        const json = await Fixtures.Json('subscription-canceled')
        const raws = ['not json LEAKY', '[]', 'null']
        for (const field of ['event_id', 'event_type', 'occurred_at', 'data'])
        {
            const copy = { ...json }
            delete copy[field]
            raws.push(JSON.stringify(copy))
        }
        raws.push(JSON.stringify({ ...json, occurred_at: 'LEAKY' }))
        raws.push(JSON.stringify({ ...json, event_id: 'LEAKY id' }))
        raws.push(JSON.stringify({ ...json, data: 'LEAKY' }))
        for (const raw of raws)
        {
            assert.throws(() => PaddleEvent.Parse(raw), (err: unknown) => err instanceof PaddleEventError && !err.message.includes('LEAKY'))
        }
    })
})
