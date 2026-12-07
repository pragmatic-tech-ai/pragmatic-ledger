import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ComponentDescriptorCodec } from '@pragmatic-tech-ai/pragmatic-component'
import { LedgerComponent, LedgerOption } from '../ledger-component.js'
import { LedgerApprovalMail } from '../ledger-approval-mail.js'
import { LedgerComponentCli } from '../ledger-component-cli.js'
import { LedgerSettings, LedgerSettingsError } from '../ledger-settings.js'

class ConfigFixture
{
    public static readonly Dir = mkdtempSync(join(tmpdir(), 'ledger-config-'))

    public static Empty(name: string): string
    {
        const path = join(ConfigFixture.Dir, name)
        writeFileSync(path, '')
        return path
    }

    public static Secret(name: string): string
    {
        const path = join(ConfigFixture.Dir, name)
        writeFileSync(path, 'x'.repeat(40))
        return path
    }

    public static readonly Password = 'smtp-pa55word-sentinel'

    /** Every setting of the SMTP group, the password in its secret file. */
    public static Mail(): Record<string, string>
    {
        const path = join(ConfigFixture.Dir, 'smtp-password')
        writeFileSync(path, ConfigFixture.Password + '\n')
        return {
            PRAGMATIC_LEDGER_SMTP_HOST: 'smtp.example.com',
            PRAGMATIC_LEDGER_SMTP_PORT: '465',
            PRAGMATIC_LEDGER_SMTP_TLS: 'implicit',
            PRAGMATIC_LEDGER_SMTP_USER: 'ledger-mailer',
            PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE: path,
            PRAGMATIC_LEDGER_SMTP_FROM: 'Pragmatic ledger <noreply@pragmatic-tech.ai>',
            PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO: 'ann@pragmatic-tech.ai, bob@pragmatic-tech.ai ANN@pragmatic-tech.ai',
        }
    }

    public static Environment(): Record<string, string>
    {
        return {
            PRAGMATIC_LEDGER_PUBLIC_URL: 'https://ledger.mesh.pragmatic-tech.ai',
            PRAGMATIC_LEDGER_DATABASE_URL_FILE: ConfigFixture.Secret('db'),
            PRAGMATIC_LEDGER_REALM_ISSUER: 'https://login.pragmatic-tech.ai/realms/pragmatic',
            PRAGMATIC_LEDGER_REALM_CLIENT_ID: 'pragmatic-ledger',
            PRAGMATIC_LEDGER_REALM_CLIENT_SECRET_FILE: ConfigFixture.Secret('client'),
            PRAGMATIC_LEDGER_SESSION_TOKEN_KEY_FILE: ConfigFixture.Secret('token-key'),
            PRAGMATIC_LEDGER_API_SECRET_FILE: ConfigFixture.Secret('api'),
            PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE: ConfigFixture.Secret('paddle'),
            PRAGMATIC_LEDGER_PADDLE_WEBHOOK_SECRET_FILE: ConfigFixture.Secret('hook'),
            PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL: 'http://platform-admin.mesh:7300',
            PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE: ConfigFixture.Secret('ent'),
        }
    }
}

describe('LedgerComponent', () =>
{
    it('declares the staff role, a Postgres database, two ports and health on the app port', () =>
    {
        const json = JSON.parse(LedgerComponent.Descriptor().ToCanonicalJson()) as Record<string, unknown>
        const parsed = ComponentDescriptorCodec.Parse(LedgerComponent.Descriptor().ToCanonicalJson())
        assert.equal(parsed.Name, 'pragmatic-ledger')
        assert.deepEqual(parsed.Roles.map(r => r.Name), ['staff'])
        assert.ok(JSON.stringify(json).includes('"postgres":true'))
        assert.ok(JSON.stringify(json).includes('"webhook"'))
    })

    it('marks every secret file setting secret (a CA file is not) and every secret required, but the optional mail group\'s', () =>
    {
        for (const setting of LedgerComponent.Settings)
        {
            assert.equal(setting.Secret, setting.Source.endsWith('_FILE') && !LedgerComponent.FileSettings.has(setting), setting.Source)
            if (setting.Secret)
            {
                assert.equal(setting.Required, setting.Option !== LedgerOption.Mail, setting.Source)
            }
        }
    })

    it('declares the SMTP settings group as the optional mail option: none required, the password a secret file', () =>
    {
        const mail = LedgerComponent.Settings.filter(s => s.Option === LedgerOption.Mail)
        assert.deepEqual(mail.map(s => s.Source), [
            'PRAGMATIC_LEDGER_SMTP_HOST',
            'PRAGMATIC_LEDGER_SMTP_PORT',
            'PRAGMATIC_LEDGER_SMTP_TLS',
            'PRAGMATIC_LEDGER_SMTP_USER',
            'PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE',
            'PRAGMATIC_LEDGER_SMTP_FROM',
            'PRAGMATIC_LEDGER_SMTP_CA_FILE',
            'PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO',
        ])
        assert.ok(mail.every(s => !s.Required && s.Default === undefined))
        assert.deepEqual(mail.filter(s => s.Secret).map(s => s.Source), ['PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE'])
        const json = JSON.parse(LedgerComponent.Descriptor().ToCanonicalJson()) as { options: Array<{ name: string, settings: Array<{ name: string, required?: boolean, secret?: boolean }> }> }
        const option = json.options.find(o => o.name === 'mail')
        assert.ok(option, 'the descriptor carries the mail option')
        assert.deepEqual(option.settings.map(s => s.name).sort(), ['caFile', 'from', 'host', 'notifyTo', 'password', 'port', 'tls', 'user'])
        assert.ok(option.settings.every(s => s.required !== true))
    })

    it('has a stable digest and the repository version', () =>
    {
        assert.equal(LedgerComponent.Descriptor().ContentDigest(), LedgerComponent.Descriptor().ContentDigest())
        const root = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as { version: string }
        assert.equal(LedgerComponent.Version, root.version)
    })
})

describe('LedgerComponentCli', () =>
{
    const Run = (argv: string[]): { Code: number, Out: string[], Err: string[] } =>
    {
        const out: string[] = []
        const err: string[] = []
        const code = LedgerComponentCli.Run(argv, { Out: line => out.push(line), Err: line => err.push(line) })
        return { Code: code, Out: out, Err: err }
    }

    it('prints the digest and emits the descriptor that hashes to it', () =>
    {
        const digest = Run(['digest']).Out[0] as string
        assert.match(digest, /^sha256:[0-9a-f]{64}$/)
        const file = join(ConfigFixture.Dir, 'out', 'component.json')
        assert.equal(Run(['emit', '--out', file, '--digest', digest]).Code, 0)
        assert.equal(readFileSync(file, 'utf8'), LedgerComponent.Descriptor().ToCanonicalJson())
    })

    it('refuses a digest that is not the descriptor\'s, and bad usage', () =>
    {
        assert.equal(Run(['emit', '--out', join(ConfigFixture.Dir, 'x.json'), '--digest', 'sha256:' + '0'.repeat(64)]).Code, 1)
        assert.equal(Run(['emit']).Code, 2)
        assert.equal(Run(['nope']).Code, 2)
    })
})

describe('LedgerSettings', () =>
{
    it('reads every setting, with defaults', () =>
    {
        const settings = LedgerSettings.FromEnvironment(ConfigFixture.Environment())
        assert.equal(settings.Port, 8080)
        assert.equal(settings.WebhookPort, 8081)
        assert.equal(settings.Bind, '0.0.0.0')
        assert.equal(settings.PaddleApiUrl, 'https://sandbox-api.paddle.com')
        assert.equal(settings.WebhookToleranceSeconds, 5)
        assert.equal(settings.TrustedProxy, false)
        assert.deepEqual(settings.AllowedHosts, [])
        assert.equal(settings.PublicUrl.host, 'ledger.mesh.pragmatic-tech.ai')
        assert.equal(settings.RealmDiscoveryUrl, undefined)
        assert.equal(settings.OidcCaBundleFile, undefined)
    })

    it('defaults the central login to the central realm and the cabinet as audience (the tokens it forwards)', () =>
    {
        const settings = LedgerSettings.FromEnvironment(ConfigFixture.Environment())
        assert.equal(settings.CentralIssuer, 'https://login.pragmatic-tech.ai/realms/central')
        assert.equal(settings.CentralAudience, 'pragmatic-cabinet')
        const pinned = LedgerSettings.FromEnvironment({ ...ConfigFixture.Environment(), PRAGMATIC_LEDGER_CENTRAL_ISSUER: 'https://login.test/realms/central', PRAGMATIC_LEDGER_CENTRAL_AUDIENCE: 'cabinet-dev' })
        assert.equal(pinned.CentralIssuer, 'https://login.test/realms/central')
        assert.equal(pinned.CentralAudience, 'cabinet-dev')
    })

    it('reads the OIDC CA bundle file (a realm on a private CA) and refuses one it cannot read', () =>
    {
        const env = ConfigFixture.Environment()
        env.PRAGMATIC_LEDGER_OIDC_CA_BUNDLE = ConfigFixture.Secret('ca.pem')
        assert.equal(LedgerSettings.FromEnvironment(env).OidcCaBundleFile, env.PRAGMATIC_LEDGER_OIDC_CA_BUNDLE)
        env.PRAGMATIC_LEDGER_OIDC_CA_BUNDLE = join(ConfigFixture.Dir, 'no-ca.pem')
        assert.throws(() => LedgerSettings.FromEnvironment(env), (err: unknown) => err instanceof LedgerSettingsError && err.Problems.includes('unreadable file PRAGMATIC_LEDGER_OIDC_CA_BUNDLE') && !err.message.includes('no-ca.pem'))
    })

    it('refuses to start without its secrets, naming the variables and never a value', () =>
    {
        const env = ConfigFixture.Environment()
        delete env.PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE
        env.PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE = join(ConfigFixture.Dir, 'missing-file')
        env.PRAGMATIC_LEDGER_PORT = '99999'
        env.PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL = 'ftp://nope'
        assert.throws(() => LedgerSettings.FromEnvironment(env), (err: unknown) =>
        {
            assert.ok(err instanceof LedgerSettingsError)
            assert.deepEqual([...err.Problems].sort(), [
                'invalid PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL',
                'invalid PRAGMATIC_LEDGER_PORT',
                'missing PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE',
                'unreadable secret file PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE',
            ])
            assert.ok(!err.message.includes('missing-file'))
            return true
        })
    })

    it('an empty environment names every required setting', () =>
    {
        assert.throws(() => LedgerSettings.FromEnvironment({}), (err: unknown) => err instanceof LedgerSettingsError && err.Problems.length === LedgerComponent.Settings.filter(s => s.Required).length)
    })
})

describe('LedgerSettings: the approval mail group (all or none)', () =>
{
    it('none set: approval email is off, one startup line, no notifier', () =>
    {
        const mail = LedgerSettings.FromEnvironment(ConfigFixture.Environment()).ApprovalMail
        assert.equal(mail.Smtp, undefined)
        assert.equal(mail.Recipients, undefined)
        assert.equal(mail.StartupLine, 'approval email: off (no SMTP settings)')
        assert.equal(mail.Notifier(), undefined)
    })

    it('all set: the SMTP settings and the de-duplicated recipients; a notifier; the line counts recipients only', () =>
    {
        const mail = LedgerSettings.FromEnvironment({ ...ConfigFixture.Environment(), ...ConfigFixture.Mail() }).ApprovalMail
        assert.equal(mail.Smtp?.Host, 'smtp.example.com')
        assert.equal(mail.Smtp?.Port, 465)
        assert.equal(mail.Smtp?.Tls, 'implicit')
        assert.equal(mail.Smtp?.FromAddress, 'noreply@pragmatic-tech.ai')
        assert.equal(mail.Smtp?.Ca, undefined)
        assert.deepEqual(mail.Recipients?.Addresses, ['ann@pragmatic-tech.ai', 'bob@pragmatic-tech.ai'])
        assert.equal(mail.StartupLine, 'approval email: on (2 recipients)')
        const one = LedgerSettings.FromEnvironment({ ...ConfigFixture.Environment(), ...ConfigFixture.Mail(), PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO: 'ann@pragmatic-tech.ai' }).ApprovalMail
        assert.equal(one.StartupLine, 'approval email: on (1 recipient)')
        assert.ok(mail.Notifier() !== undefined)
        assert.equal(LedgerApprovalMail.ConsoleTitle, 'Pragmatic ledger')
        for (const text of [mail.StartupLine, JSON.stringify(mail.Smtp), String(mail.Smtp)])
        {
            assert.ok(!text.includes(ConfigFixture.Password))
            assert.ok(!text.includes('ann@'), 'no recipient address in what may be logged')
        }
    })

    it('reads the optional CA file and refuses one it cannot read', () =>
    {
        const env = { ...ConfigFixture.Environment(), ...ConfigFixture.Mail(), PRAGMATIC_LEDGER_SMTP_CA_FILE: ConfigFixture.Secret('smtp-ca.pem') }
        assert.ok(LedgerSettings.FromEnvironment(env).ApprovalMail.Smtp?.Ca !== undefined)
        env.PRAGMATIC_LEDGER_SMTP_CA_FILE = join(ConfigFixture.Dir, 'no-smtp-ca.pem')
        assert.throws(() => LedgerSettings.FromEnvironment(env), (err: unknown) => err instanceof LedgerSettingsError && err.Problems.includes('unreadable file PRAGMATIC_LEDGER_SMTP_CA_FILE'))
    })

    it('some but not all set (host set, password file missing): refuses to start, naming every missing setting', () =>
    {
        const env = { ...ConfigFixture.Environment(), PRAGMATIC_LEDGER_SMTP_HOST: 'smtp.example.com', PRAGMATIC_LEDGER_SMTP_PORT: '587', PRAGMATIC_LEDGER_SMTP_TLS: 'starttls' }
        assert.throws(() => LedgerSettings.FromEnvironment(env), (err: unknown) =>
        {
            assert.ok(err instanceof LedgerSettingsError)
            assert.deepEqual([...err.Problems].sort(), [
                'missing PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO (the SMTP settings are all or none)',
                'missing PRAGMATIC_LEDGER_SMTP_FROM (the SMTP settings are all or none)',
                'missing PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE (the SMTP settings are all or none)',
                'missing PRAGMATIC_LEDGER_SMTP_USER (the SMTP settings are all or none)',
            ])
            return true
        })
    })

    it('the CA file alone is a partial group too', () =>
    {
        const env = { ...ConfigFixture.Environment(), PRAGMATIC_LEDGER_SMTP_CA_FILE: ConfigFixture.Secret('lonely-ca.pem') }
        assert.throws(() => LedgerSettings.FromEnvironment(env), (err: unknown) => err instanceof LedgerSettingsError && err.Problems.length === 7 && err.Problems.includes('missing PRAGMATIC_LEDGER_SMTP_HOST (the SMTP settings are all or none)'))
    })

    it('every setting present but one missing password file: unreadable, never its path', () =>
    {
        const env = { ...ConfigFixture.Environment(), ...ConfigFixture.Mail(), PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE: join(ConfigFixture.Dir, 'no-password') }
        assert.throws(() => LedgerSettings.FromEnvironment(env), (err: unknown) => err instanceof LedgerSettingsError && err.Problems.includes('unreadable secret file PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE') && !err.message.includes('no-password'))
    })

    it('an invalid SMTP value or recipient list is a startup error that never carries the password', () =>
    {
        const tls = { ...ConfigFixture.Environment(), ...ConfigFixture.Mail(), PRAGMATIC_LEDGER_SMTP_TLS: 'none' }
        assert.throws(() => LedgerSettings.FromEnvironment(tls), (err: unknown) =>
        {
            assert.ok(err instanceof LedgerSettingsError)
            assert.equal(err.Problems.length, 1)
            assert.match(err.Problems[0] as string, /^invalid SMTP settings: .*Tls must be implicit or starttls/)
            assert.ok(!err.message.includes(ConfigFixture.Password))
            return true
        })
        const port = { ...ConfigFixture.Environment(), ...ConfigFixture.Mail(), PRAGMATIC_LEDGER_SMTP_PORT: '0' }
        assert.throws(() => LedgerSettings.FromEnvironment(port), (err: unknown) => err instanceof LedgerSettingsError && err.Problems.includes('invalid PRAGMATIC_LEDGER_SMTP_PORT'))
        const to = { ...ConfigFixture.Environment(), ...ConfigFixture.Mail(), PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO: 'ann@pragmatic-tech.ai, not-an-address' }
        assert.throws(() => LedgerSettings.FromEnvironment(to), (err: unknown) =>
        {
            assert.ok(err instanceof LedgerSettingsError)
            assert.match(err.Problems[0] as string, /^invalid PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO: .*position 2/)
            assert.ok(!err.message.includes('ann@'), 'the list itself is not echoed')
            assert.ok(!err.message.includes(ConfigFixture.Password))
            return true
        })
        const empty = { ...ConfigFixture.Environment(), ...ConfigFixture.Mail(), PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE: ConfigFixture.Empty('empty-password') }
        assert.throws(() => LedgerSettings.FromEnvironment(empty), (err: unknown) =>
        {
            assert.ok(err instanceof LedgerSettingsError)
            assert.deepEqual(err.Problems, ['empty secret file PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE'])
            assert.ok(!err.message.includes('empty-password'), 'never the path')
            return true
        })
    })

    it('the public URL is the approval link base: https, or http only on loopback', () =>
    {
        assert.equal(LedgerSettings.FromEnvironment({ ...ConfigFixture.Environment(), PRAGMATIC_LEDGER_PUBLIC_URL: 'http://localhost:8080' }).PublicUrl.port, '8080')
        assert.throws(() => LedgerSettings.FromEnvironment({ ...ConfigFixture.Environment(), PRAGMATIC_LEDGER_PUBLIC_URL: 'http://ledger.mesh.pragmatic-tech.ai' }), (err: unknown) => err instanceof LedgerSettingsError && err.Problems.includes('invalid PRAGMATIC_LEDGER_PUBLIC_URL (https, or http on a loopback host: approval links point at it)'))
        assert.match(LedgerComponent.PublicUrlSetting.Description, /https; http only on a loopback host/)
    })
})
