import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { LedgerComponent } from '../server/src/config/ledger-component.js'
import { LedgerShellConfig } from '../ui/src/boot/ledger-shell-config.js'

// Who resolves agent approvals has a home on each side of the wire: the server's automation Resolver is the staff
// application role; the staff UI shows the pending badge and opens an approval link only for that role. They must
// name the same role.
describe('the approval resolver role', () =>
{
    it('the staff UI shapes the page by the role the server authorizes resolvers with', () =>
    {
        assert.equal(LedgerShellConfig.ResolverRole, LedgerComponent.StaffRole)
    })
})
