import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { LedgerApplication } from '../server/src/host/ledger-application.js'
import { LedgerShellConfig } from '../ui/src/boot/ledger-shell-config.js'

// The signed-out page has a home on each side of the wire: the server registers it as the realm client's post-logout
// redirect URI, the staff UI shows sign-in there instead of redirecting. They must name the same path.
describe('the signed-out page', () =>
{
    it('the server sends the realm to the path the staff UI shows sign-in at', () =>
    {
        assert.equal(LedgerApplication.SignedOutPath, LedgerShellConfig.Config.Paths.SignedOut)
        assert.equal(LedgerShellConfig.Config.IsSignedOutPage(LedgerApplication.SignedOutPath), true)
    })
})
