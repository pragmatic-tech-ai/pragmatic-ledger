import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SubscriptionState } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { PaddleSubscriptionStates } from '../states/paddle-subscription-states.js'
import { PaddleSubscriptionStatus } from '../model/paddle-subscription.js'

describe('PaddleSubscriptionStates', () =>
{
    it('maps every Paddle status to the ledger subscription state', () =>
    {
        assert.equal(PaddleSubscriptionStates.SubscriptionStateOf(PaddleSubscriptionStatus.Active), SubscriptionState.Active)
        assert.equal(PaddleSubscriptionStates.SubscriptionStateOf(PaddleSubscriptionStatus.Trialing), SubscriptionState.Trialing)
        assert.equal(PaddleSubscriptionStates.SubscriptionStateOf(PaddleSubscriptionStatus.PastDue), SubscriptionState.PastDue)
        assert.equal(PaddleSubscriptionStates.SubscriptionStateOf(PaddleSubscriptionStatus.Paused), SubscriptionState.Paused)
        assert.equal(PaddleSubscriptionStates.SubscriptionStateOf(PaddleSubscriptionStatus.Canceled), SubscriptionState.Cancelled)
    })
})
