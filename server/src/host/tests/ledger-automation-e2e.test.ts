import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PgSession } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { SqlTestSessions } from '@pragmatic-tech-ai/pragmatic-realm-adapters/testing'
import { FakeOidcHttpClient, FakeOidcIdp } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc/testing'
import type { IMailSender, MailMessage } from '@pragmatic-tech-ai/pragmatic-mail'
import { LedgerSettings } from '../../config/ledger-settings.js'
import { LedgerApplication } from '../ledger-application.js'

/** The in-process SMTP sink: records every mail the approval notifier sends (pragmatic-mail's own suite covers SMTP). */
class MailSink implements IMailSender
{
    public readonly Sent: MailMessage[] = []

    public async Send(message: MailMessage): Promise<void>
    {
        this.Sent.push(message)
    }

    /** Resolves once `count` mails were sent, or rejects after `ms`. */
    public async Until(count: number, ms: number = 2000): Promise<void>
    {
        const deadline = Date.now() + ms
        while (this.Sent.length < count)
        {
            if (Date.now() > deadline)
            {
                throw new Error('expected ' + count + ' mail(s), got ' + this.Sent.length)
            }
            await new Promise(resolve => setTimeout(resolve, 10))
        }
    }
}

/** A loopback port nothing listens on: bound, then closed. */
class ClosedPort
{
    public static async Take(): Promise<number>
    {
        const server = createServer()
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
        const port = (server.address() as { port: number }).port
        await new Promise<void>(resolve => server.close(() => resolve()))
        return port
    }
}

/** What a composition takes beyond the base settings: more environment (the SMTP group) and the mail sink. */
interface StartOptions
{
    Env?: Record<string, string>
    MailSender?: IMailSender
}

interface Reply
{
    status: number
    body: string
}

/**
 * The full automation model over a composed ledger (pg-mem, fake realm + central IdPs) and the real LedgerServiceBearer:
 * a service principal `coordinator` holding staff, a staff human (cookie session via the realm), and the always-on gate
 * with its SQL stores. Autonomous is not reachable from a staff mutation (none is Autonomous); Supervised queues → the
 * staff human approves → the agent redeems once; None refuses; the owner drives the kill switch and settings from the
 * staff-authorized policy routes; the agent can never resolve or re-leash itself; a Sensitive field is redacted in the
 * preview; and no non-service token makes a service session.
 */
class Fixture
{
    public static readonly Loopback = '127.0.0.1'
    public static readonly ClientId = 'coordinator'
    public static readonly Agent = 'agent:coordinator'
    public static readonly StaffSubject = 'staff-1'
    public static readonly StaffEmail = 'ann@pragmatic-tech.ai'
    public static readonly Resource = 'pragmatic-ledger'
    public static readonly OtherResource = 'pragmatic-platform-admin'
    public static readonly CookiePrefix = 'ledger_session='
    public static readonly ApprovalHeader = 'pragmatic-approval'
    public static readonly PlansPath = '/api/ledger/plans'
    public static readonly PlanUpsertAction = 'ledger.plan.upsert'
    public static readonly CapPath = '/api/ledger/clients/pragmatic/cap'
    public static readonly SetCapAction = 'ledger.client.set-cap'
    public static readonly CapValue = 42
    public static readonly AdminsPath = '/api/ledger/clients/pragmatic/admins'
    public static readonly CodesPath = '/api/ledger/campaigns/camp1/codes'
    public static readonly PolicyPath = '/api/automation/policy'
    public static readonly ApprovalsPath = '/api/automation/approvals/'
    public static readonly ApproveSuffix = '/approve'
    public static readonly RefuseSuffix = '/refuse'
    public static readonly AuditPath = '/api/ledger/audit'
    public static readonly SensitiveMask = '[sensitive]'
    public static readonly SecretCode = 'SECRET-CODE-XYZ'

    public static readonly PlanBody = { PlanId: 'free', Name: 'Free', Description: 'Later', Limits: { tenants: 1, hives: 1 }, PaddlePriceId: null, Offered: false }

    private static readonly Dir = mkdtempSync(join(tmpdir(), 'ledger-automation-'))
    private static readonly TokenKey = randomBytes(32).toString('base64url')

    public Realm!: FakeOidcIdp
    public RealmHttp!: FakeOidcHttpClient
    public Central!: FakeOidcIdp
    public App!: LedgerApplication
    public Main!: string

    public static readonly SmtpPassword = 'smtp-pa55word-sentinel'
    public static readonly NotifyTo = 'ann@pragmatic-tech.ai bob@pragmatic-tech.ai'

    /** The whole SMTP settings group, pointing at `port` on loopback. */
    public static MailEnv(port: number): Record<string, string>
    {
        return {
            PRAGMATIC_LEDGER_SMTP_HOST: Fixture.Loopback,
            PRAGMATIC_LEDGER_SMTP_PORT: String(port),
            PRAGMATIC_LEDGER_SMTP_TLS: 'implicit',
            PRAGMATIC_LEDGER_SMTP_USER: 'ledger-mailer',
            PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE: Fixture.File('smtp-password', Fixture.SmtpPassword + '\n'),
            PRAGMATIC_LEDGER_SMTP_FROM: 'noreply@pragmatic-tech.ai',
            PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO: Fixture.NotifyTo,
        }
    }

    public static async Start(options: StartOptions = {}): Promise<Fixture>
    {
        const F = new Fixture()
        F.Realm = await FakeOidcIdp.Create('https://login.pragmatic-tech.ai/realms/pragmatic')
        F.Realm.EndSessionEndpoint = F.Realm.Issuer + '/protocol/openid-connect/logout'
        F.RealmHttp = new FakeOidcHttpClient(F.Realm)
        F.Central = await FakeOidcIdp.Create('https://login.pragmatic-tech.ai/realms/central')
        const bundle = join(Fixture.Dir, 'ui')
        mkdirSync(bundle, { recursive: true })
        writeFileSync(join(bundle, 'index.html'), '<!doctype html><title>Pragmatic Ledger</title>')
        const settings = Fixture.Settings(F.Realm, F.Central, options.Env ?? {})
        F.App = await LedgerApplication.Compose(settings, { Session: new PgSession(SqlTestSessions.MemPool()), RealmHttp: F.RealmHttp, CentralHttp: new FakeOidcHttpClient(F.Central), BundleRoot: bundle, MailSender: options.MailSender })
        await F.App.Main.Listen(0, Fixture.Loopback)
        await F.App.Webhooks.Listen(0, Fixture.Loopback)
        F.Main = 'http://' + Fixture.Loopback + ':' + F.App.Main.Address().port
        return F
    }

    private static Settings(realm: FakeOidcIdp, central: FakeOidcIdp, more: Record<string, string>): LedgerSettings
    {
        return LedgerSettings.FromEnvironment({
            PRAGMATIC_LEDGER_PUBLIC_URL: 'http://' + Fixture.Loopback,
            PRAGMATIC_LEDGER_DATABASE_URL_FILE: Fixture.File('db', 'postgres://unused'),
            PRAGMATIC_LEDGER_REALM_ISSUER: realm.Issuer,
            PRAGMATIC_LEDGER_REALM_CLIENT_ID: Fixture.Resource,
            PRAGMATIC_LEDGER_REALM_CLIENT_SECRET_FILE: Fixture.File('client', 'realm-client-secret\n'),
            PRAGMATIC_LEDGER_SESSION_TOKEN_KEY_FILE: Fixture.File('token-key', Fixture.TokenKey),
            PRAGMATIC_LEDGER_CENTRAL_ISSUER: central.Issuer,
            PRAGMATIC_LEDGER_CENTRAL_AUDIENCE: 'pragmatic-cabinet',
            PRAGMATIC_LEDGER_API_SECRET_FILE: Fixture.File('api', randomBytes(32)),
            PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE: Fixture.File('paddle', 'pdl_sdbx_apikey_test\n'),
            PRAGMATIC_LEDGER_PADDLE_WEBHOOK_SECRET_FILE: Fixture.File('hook', 'pdl_ntfset_secret\n'),
            PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL: 'http://127.0.0.1:9',
            PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE: Fixture.File('ent', randomBytes(32)),
            ...more,
        })
    }

    public static File(name: string, content: string | Buffer): string
    {
        const path = join(Fixture.Dir, name)
        writeFileSync(path, content)
        return path
    }

    /** The staff human's session cookie, signed in through the realm (sub staff-1, email ann@…, the staff app role). */
    public async StaffCookie(): Promise<string>
    {
        const begin = await fetch(this.Main + '/auth/oidc/begin', { redirect: 'manual' })
        const authorize = new URL(begin.headers.get('location') ?? '')
        const idToken = await this.Realm.MintIdToken({ sub: Fixture.StaffSubject, aud: Fixture.Resource, nonce: authorize.searchParams.get('nonce'), email: Fixture.StaffEmail, roles: [], app_roles: { [Fixture.Resource]: ['staff'] } })
        this.RealmHttp.NextTokenResponse = this.Realm.TokenResponse(idToken)
        const callback = await fetch(this.Main + '/auth/oidc/callback?code=c&state=' + encodeURIComponent(authorize.searchParams.get('state') ?? ''), { redirect: 'manual' })
        return (callback.headers.get('set-cookie') ?? '').split(';')[0] as string
    }

    /** A realm service access token for the coordinator, holding the ledger staff app role. */
    public async ServiceToken(options: { audience?: string, principal?: string } = {}): Promise<string>
    {
        return this.Realm.MintIdToken({
            sub: 'service:' + Fixture.ClientId,
            aud: options.audience ?? Fixture.Resource,
            azp: Fixture.ClientId,
            pragmatic_principal: options.principal ?? 'service',
            app_roles: { [Fixture.Resource]: ['staff'] },
        }, { typ: 'at+jwt' })
    }

    public async Bearer(options: { audience?: string, principal?: string } = {}): Promise<Record<string, string>>
    {
        return { authorization: 'Bearer ' + await this.ServiceToken(options) }
    }

    public async Send(method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<Reply>
    {
        const init: RequestInit = { method, redirect: 'manual', headers: { origin: this.Main, ...headers } }
        if (body !== undefined)
        {
            init.body = body
            ;(init.headers as Record<string, string>)['content-type'] = 'application/json'
        }
        const res = await fetch(this.Main + path, init)
        return { status: res.status, body: await res.text() }
    }

    public async GetPolicy(cookie: string): Promise<Record<string, unknown>>
    {
        const reply = await this.Send('GET', Fixture.PolicyPath, { cookie })
        assert.equal(reply.status, 200)
        return JSON.parse(reply.body) as Record<string, unknown>
    }

    public async Audit(cookie: string): Promise<Array<{ Actor: string, Target: string, Status: number, Note: string | null }>>
    {
        const reply = await this.Send('GET', Fixture.AuditPath, { cookie })
        assert.equal(reply.status, 200)
        return (JSON.parse(reply.body) as { Entries: Array<{ Actor: string, Target: string, Status: number, Note: string | null }> }).Entries
    }

    public async Stop(): Promise<void>
    {
        await this.App.Stop()
    }
}

describe('ledger automation model (service principal end-to-end)', () =>
{
    let F: Fixture
    const C = Fixture

    beforeEach(async () => { F = await Fixture.Start() })
    afterEach(async () => await F.Stop())

    it('scenario 1 — Supervised: queue (202), idempotent re-send, human approve, agent redeem once, replay 409, audited lifecycle', async () =>
    {
        const bearer = await F.Bearer()
        const body = JSON.stringify(C.PlanBody)
        const queued = await F.Send('POST', C.PlansPath, bearer, body)
        assert.equal(queued.status, 202)
        const approval = (JSON.parse(queued.body) as { approval: { id: string, status: string, action: string } }).approval
        assert.equal(approval.status, 'pending')
        assert.equal(approval.action, C.PlanUpsertAction)

        const again = await F.Send('POST', C.PlansPath, bearer, body)
        assert.equal((JSON.parse(again.body) as { approval: { id: string } }).approval.id, approval.id, 'an identical re-send gives the same id')

        const cookie = await F.StaffCookie()
        const approved = await F.Send('POST', C.ApprovalsPath + approval.id + C.ApproveSuffix, { cookie })
        assert.ok(approved.status >= 200 && approved.status < 300, 'the staff human approves (2xx)')

        const redeemed = await F.Send('POST', C.PlansPath, { ...bearer, [C.ApprovalHeader]: approval.id }, body)
        assert.equal(redeemed.status, 200, 'the agent re-sends with the approval id and it executes')

        const replay = await F.Send('POST', C.PlansPath, { ...bearer, [C.ApprovalHeader]: approval.id }, body)
        assert.equal(replay.status, 409)
        assert.equal((JSON.parse(replay.body) as { reason: string }).reason, 'used')

        const log = await F.Audit(cookie)
        const queueEntry = log.find(e => e.Target === C.PlansPath && e.Status === 202)
        const approveEntry = log.find(e => e.Target.endsWith(approval.id + C.ApproveSuffix))
        const executeEntry = log.find(e => e.Target === C.PlansPath && e.Status === 200)
        assert.equal(queueEntry?.Actor, C.Agent, 'queued under the agent')
        assert.equal(approveEntry?.Actor, C.StaffEmail, 'the approve is logged under the staff email')
        assert.equal(executeEntry?.Actor, C.Agent, 'executed under the agent')
        assert.match(executeEntry?.Note ?? '', new RegExp('approved by ' + C.StaffSubject + ', approval ' + approval.id))
        // No body, code or token leaks into any note.
        for (const entry of [queueEntry, approveEntry, executeEntry])
        {
            assert.doesNotMatch(entry?.Note ?? '', /free|Later/)
        }
    })

    it('scenario 2a — an invite body queues under ledger.admin.invite; after approve + redeem exactly one pending admin exists', async () =>
    {
        const bearer = await F.Bearer()
        const body = JSON.stringify({ Issuer: F.Central.Issuer, Email: 'newadmin@acme.test' })
        const queued = await F.Send('POST', C.AdminsPath, bearer, body)
        assert.equal(queued.status, 202)
        const approval = (JSON.parse(queued.body) as { approval: { id: string, action: string } }).approval
        assert.equal(approval.action, 'ledger.admin.invite')

        const cookie = await F.StaffCookie()
        assert.ok((await F.Send('POST', C.ApprovalsPath + approval.id + C.ApproveSuffix, { cookie })).status < 300)
        assert.equal((await F.Send('POST', C.AdminsPath, { ...bearer, [C.ApprovalHeader]: approval.id }, body)).status, 200)

        const detail = await F.App.Ledger.Detail('pragmatic')
        assert.equal(detail.PendingAdmins.length, 1, 'exactly one pending admin after the invite is redeemed')
        assert.equal(detail.PendingAdmins[0]?.Email, 'newadmin@acme.test')
    })

    it('scenario 2b — a subject-bind body is None: 403 action ledger.admin.bind-subject, reason ceiling, never queued', async () =>
    {
        const bearer = await F.Bearer()
        const body = JSON.stringify({ Subject: F.Central.Issuer + '|abc', Issuer: F.Central.Issuer, Email: 'x@acme.test' })
        const reply = await F.Send('POST', C.AdminsPath, bearer, body)
        assert.equal(reply.status, 403)
        const problem = JSON.parse(reply.body) as { action: string, reason: string }
        assert.equal(problem.action, 'ledger.admin.bind-subject')
        assert.equal(problem.reason, 'ceiling')
    })

    it('scenario 3 — the agent cannot loosen its own leash: policy PUT, approve and refuse are all 403 automation_forbidden', async () =>
    {
        const bearer = await F.Bearer()
        const put = await F.Send('PUT', C.PolicyPath, bearer, JSON.stringify({ schema: 1, enabled: true, settings: [] }))
        const approve = await F.Send('POST', C.ApprovalsPath + 'anything' + C.ApproveSuffix, bearer)
        const refuse = await F.Send('POST', C.ApprovalsPath + 'anything' + C.RefuseSuffix, bearer, JSON.stringify({ reason: 'no' }))
        for (const reply of [put, approve, refuse])
        {
            assert.equal(reply.status, 403)
            assert.equal((JSON.parse(reply.body) as { error: string }).error, 'automation_forbidden')
        }
    })

    it('scenario 4 — kill switch refuses (403 disabled); a per-principal None setting refuses (403 setting)', async () =>
    {
        const cookie = await F.StaffCookie()
        const policy = await F.GetPolicy(cookie)
        const off = await F.Send('PUT', C.PolicyPath, { cookie }, JSON.stringify({ ...policy, enabled: false }))
        assert.ok(off.status < 300)
        const disabled = await F.Send('POST', C.PlansPath, await F.Bearer(), JSON.stringify(C.PlanBody))
        assert.equal(disabled.status, 403)
        assert.equal((JSON.parse(disabled.body) as { reason: string }).reason, 'disabled')

        const base = await F.GetPolicy(cookie)
        const lowered = await F.Send('PUT', C.PolicyPath, { cookie }, JSON.stringify({ ...base, enabled: true, settings: [{ action: C.PlanUpsertAction, principal: C.ClientId, level: 'none' }] }))
        assert.ok(lowered.status < 300)
        const refused = await F.Send('POST', C.PlansPath, await F.Bearer(), JSON.stringify(C.PlanBody))
        assert.equal(refused.status, 403)
        assert.equal((JSON.parse(refused.body) as { reason: string }).reason, 'setting')
    })

    it('scenario 5 — a campaign add-code approval preview redacts the Code (the redeemable code never stored)', async () =>
    {
        const bearer = await F.Bearer()
        const queued = await F.Send('POST', C.CodesPath, bearer, JSON.stringify({ Code: C.SecretCode, MaxUses: 5, ExpiresAt: null }))
        assert.equal(queued.status, 202)
        const id = (JSON.parse(queued.body) as { approval: { id: string } }).approval.id
        const view = await F.Send('GET', C.ApprovalsPath + id, bearer)
        assert.equal(view.status, 200)
        const preview = (JSON.parse(view.body) as { preview: string }).preview
        assert.doesNotMatch(preview, new RegExp(C.SecretCode), 'the redeemable code is never in the preview')
        assert.ok(preview.includes(C.SensitiveMask), 'the Code field is masked')
    })

    it('scenario 6 — no non-service token makes a service session: wrong audience → 401, a person token → 401', async () =>
    {
        const wrongAud = await F.Send('POST', C.PlansPath, await F.Bearer({ audience: C.OtherResource }), JSON.stringify(C.PlanBody))
        assert.equal(wrongAud.status, 401)
        const person = await F.Send('POST', C.PlansPath, await F.Bearer({ principal: 'person' }), JSON.stringify(C.PlanBody))
        assert.equal(person.status, 401)
    })

    it('scenario 7 — set-cap is Supervised: queue (202), human approve, agent redeem sets the client cap (200), replay 409', async () =>
    {
        const bearer = await F.Bearer()
        const body = JSON.stringify({ Tenants: C.CapValue })
        const queued = await F.Send('POST', C.CapPath, bearer, body)
        assert.equal(queued.status, 202)
        const approval = (JSON.parse(queued.body) as { approval: { id: string, action: string } }).approval
        assert.equal(approval.action, C.SetCapAction)

        const cookie = await F.StaffCookie()
        assert.ok((await F.Send('POST', C.ApprovalsPath + approval.id + C.ApproveSuffix, { cookie })).status < 300)

        const redeemed = await F.Send('POST', C.CapPath, { ...bearer, [C.ApprovalHeader]: approval.id }, body)
        assert.equal(redeemed.status, 200)
        assert.equal((JSON.parse(redeemed.body) as { Cap: number | null }).Cap, C.CapValue, 'the redeemed set-cap set the client tenant cap')

        const replay = await F.Send('POST', C.CapPath, { ...bearer, [C.ApprovalHeader]: approval.id }, body)
        assert.equal(replay.status, 409)
    })
})

describe('ledger approval link and approval email (Lane F2)', () =>
{
    const C = Fixture
    let F: Fixture | undefined

    afterEach(async () =>
    {
        await F?.Stop()
        F = undefined
    })

    it('the 202 and the approval view carry the console link <public URL>/?approval=<id>', async () =>
    {
        F = await Fixture.Start()
        const queued = await F.Send('POST', C.PlansPath, await F.Bearer(), JSON.stringify(C.PlanBody))
        assert.equal(queued.status, 202)
        const approval = (JSON.parse(queued.body) as { approval: { id: string, link: string } }).approval
        assert.equal(approval.link, 'http://' + C.Loopback + '/?approval=' + encodeURIComponent(approval.id))
        const view = await F.Send('GET', C.ApprovalsPath + approval.id, { cookie: await F.StaffCookie() })
        assert.equal((JSON.parse(view.body) as { link: string }).link, approval.link)
    })

    it('with the SMTP group set, a new approval mails once; an identical re-send mails nothing more', async () =>
    {
        const sink = new MailSink()
        F = await Fixture.Start({ Env: Fixture.MailEnv(465), MailSender: sink })
        const bearer = await F.Bearer()
        const body = JSON.stringify(C.PlanBody)
        const first = await F.Send('POST', C.PlansPath, bearer, body)
        assert.equal(first.status, 202)
        await sink.Until(1)
        const again = await F.Send('POST', C.PlansPath, bearer, body)
        assert.equal(again.status, 202)
        assert.equal((JSON.parse(again.body) as { approval: { id: string } }).approval.id, (JSON.parse(first.body) as { approval: { id: string } }).approval.id)
        await new Promise(resolve => setTimeout(resolve, 200))
        assert.equal(sink.Sent.length, 1, 'the re-send found the pending approval: no second mail')
    })

    it('without the SMTP group nothing is mailed, even with a sender seam', async () =>
    {
        const sink = new MailSink()
        F = await Fixture.Start({ MailSender: sink })
        assert.equal((await F.Send('POST', C.PlansPath, await F.Bearer(), JSON.stringify(C.PlanBody))).status, 202)
        await new Promise(resolve => setTimeout(resolve, 200))
        assert.equal(sink.Sent.length, 0)
    })

    it('the mail round trip: exactly one mail to the configured recipients, subject Approval needed: <action>, the link, and nothing of the request', async () =>
    {
        const sink = new MailSink()
        F = await Fixture.Start({ Env: Fixture.MailEnv(465), MailSender: sink })
        const sentinel = 'SENTINEL-BODY-7c1e'
        const queued = await F.Send('POST', C.PlansPath, await F.Bearer(), JSON.stringify({ ...C.PlanBody, Description: sentinel }))
        assert.equal(queued.status, 202)
        const approval = (JSON.parse(queued.body) as { approval: { id: string, link: string } }).approval
        await sink.Until(1)
        await new Promise(resolve => setTimeout(resolve, 100))
        assert.equal(sink.Sent.length, 1)
        const mail = sink.Sent[0] as MailMessage
        assert.deepEqual([...mail.To], ['ann@pragmatic-tech.ai', 'bob@pragmatic-tech.ai'])
        assert.equal(mail.Subject, 'Approval needed: ' + C.PlanUpsertAction)
        assert.ok(mail.Text.includes(approval.link), 'the mail carries the console link')
        assert.ok(mail.Text.includes('Pragmatic ledger'), 'the mail names the console')
        assert.ok(mail.Text.includes(C.Agent.replace('agent:', '')), 'the mail names the agent')
        // The request itself never travels: not the body (its sentinel), the preview, the method or the path.
        const view = await F.Send('GET', C.ApprovalsPath + approval.id, { cookie: await F.StaffCookie() })
        assert.ok((JSON.parse(view.body) as { preview: string }).preview.includes(sentinel), 'the sentinel is in the request preview')
        for (const absent of [sentinel, 'preview', 'POST', '/api/', 'Free'])
        {
            assert.ok(!mail.Text.includes(absent) && !mail.Subject.includes(absent), absent)
        }
    })

    it('SMTP configured but unreachable: the 202 arrives promptly; one log line names the failure without the password', async () =>
    {
        const logged: string[] = []
        mock.method(console, 'error', (...parts: unknown[]) => { logged.push(parts.map(part => part instanceof Error ? part.name + ': ' + part.message + (part.stack ?? '') : String(part)).join(' ')) })
        try
        {
            F = await Fixture.Start({ Env: Fixture.MailEnv(await ClosedPort.Take()) })
            const started = Date.now()
            const queued = await F.Send('POST', C.PlansPath, await F.Bearer(), JSON.stringify(C.PlanBody))
            const elapsed = Date.now() - started
            assert.equal(queued.status, 202)
            assert.ok(elapsed < 1000, 'the 202 is not held by the mail: ' + elapsed + ' ms')
            const id = (JSON.parse(queued.body) as { approval: { id: string } }).approval.id
            const deadline = Date.now() + 15_000
            while (!logged.some(line => line.includes(id)) && Date.now() < deadline)
            {
                await new Promise(resolve => setTimeout(resolve, 20))
            }
            await new Promise(resolve => setTimeout(resolve, 200))
            const lines = logged.filter(line => line.includes(id))
            assert.equal(lines.length, 1, 'one log line for the failed mail: ' + logged.join(' / '))
            assert.match(lines[0] as string, /ApprovalNotifyError/)
            for (const line of logged)
            {
                assert.ok(!line.includes(Fixture.SmtpPassword), 'never the password')
                assert.ok(!line.includes('ann@pragmatic-tech.ai') && !line.includes('bob@pragmatic-tech.ai'), 'never a recipient')
            }
            // The request stands: the approval is pending for staff (the badge and the Approvals page stay the signal).
            const list = await F.Send('GET', '/api/automation/approvals?status=pending', { cookie: await F.StaffCookie() })
            assert.deepEqual((JSON.parse(list.body) as { approvals: Array<{ id: string }> }).approvals.map(a => a.id), [id])
        }
        finally
        {
            mock.restoreAll()
        }
    })
})
