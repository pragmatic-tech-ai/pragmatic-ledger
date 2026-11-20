import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ClientKinds } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { RegisterClientRequest } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { LedgerIdRule } from '../ui/src/shell/ledger-id-rule.js'

// The staff UI copies the contracts' id patterns (it does not depend on the contracts); they must stay equal.
describe('the staff UI id rules match the contracts', () =>
{
    it('campaign and plan ids: ClientKinds.IdPattern', () =>
    {
        assert.equal(LedgerIdRule.Id.Pattern.source, ClientKinds.IdPattern.source)
        assert.equal(LedgerIdRule.Id.Pattern.flags, ClientKinds.IdPattern.flags)
    })

    it('invitation codes: RegisterClientRequest.CodePattern', () =>
    {
        assert.equal(LedgerIdRule.InvitationCode.Pattern.source, RegisterClientRequest.CodePattern.source)
        assert.equal(LedgerIdRule.InvitationCode.Pattern.flags, RegisterClientRequest.CodePattern.flags)
    })
})
