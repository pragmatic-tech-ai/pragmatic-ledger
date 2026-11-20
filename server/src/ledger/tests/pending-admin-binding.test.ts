import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { IRealmTokenVerifier, RealmTokenPrincipal } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'
import { PendingAdminBindingVerifier } from '../pending-admin-binding-verifier.js'
import { LedgerFixtures, LedgerHarness } from '../../tests/support/ledger-harness.js'

/** A token verifier that answers a fixed principal (or none). */
class FixedTokens implements IRealmTokenVerifier
{
    public constructor(private readonly principal: Partial<RealmTokenPrincipal> | undefined)
    {
    }

    public async Verify(): Promise<RealmTokenPrincipal | undefined>
    {
        return this.principal as RealmTokenPrincipal | undefined
    }
}

class Principals
{
    public static Of(email: string | undefined, verified: boolean): Partial<RealmTokenPrincipal>
    {
        return { Issuer: LedgerFixtures.Issuer, Subject: 'u9', Email: email, EmailVerified: verified }
    }
}

describe('PendingAdminBindingVerifier', () =>
{
    it('binds a pending admin on a verified email and answers the principal unchanged', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        await h.Service.AddPendingAdmin('pragmatic', LedgerFixtures.Issuer, 'owner@pragmatic-tech.ai')
        const principal = Principals.Of('owner@pragmatic-tech.ai', true)
        const answered = await new PendingAdminBindingVerifier(new FixedTokens(principal), h.Service, () => undefined).Verify('token')
        assert.equal(answered, principal)
        assert.deepEqual((await h.Service.Detail('pragmatic')).Admins.map(a => a.Subject.Subject), ['u9'])
    })

    it('never binds on an unverified or missing email, nor without a principal', async () =>
    {
        const h = await LedgerHarness.Create()
        await h.Service.Seed()
        await h.Service.AddPendingAdmin('pragmatic', LedgerFixtures.Issuer, 'owner@pragmatic-tech.ai')
        for (const principal of [Principals.Of('owner@pragmatic-tech.ai', false), Principals.Of(undefined, false), undefined])
        {
            assert.equal(await new PendingAdminBindingVerifier(new FixedTokens(principal), h.Service, () => undefined).Verify('token'), principal)
        }
        assert.deepEqual((await h.Service.Detail('pragmatic')).Admins, [])
        assert.equal((await h.Service.Detail('pragmatic')).PendingAdmins.length, 1)
    })

    it('a failed binding is logged and does not fail the caller', async () =>
    {
        const h = await LedgerHarness.Create()
        const logs: string[] = []
        const broken = Object.assign(Object.create(h.Service) as typeof h.Service, { BindPendingAdmin: async () => { throw new Error('db down') } })
        const principal = Principals.Of('owner@pragmatic-tech.ai', true)
        assert.equal(await new PendingAdminBindingVerifier(new FixedTokens(principal), broken, line => logs.push(line)).Verify('token'), principal)
        assert.equal(logs.length, 1)
        assert.ok(!logs[0]?.includes('owner@'), 'the log names no email')
        assert.equal(await new PendingAdminBindingVerifier(new FixedTokens(Principals.Of('not an email', true)), broken, line => logs.push(line)).Verify('token') !== undefined, true)
        assert.equal(logs.length, 1, 'a malformed email is skipped, not logged')
    })
})
