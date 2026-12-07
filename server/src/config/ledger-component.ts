import { ComponentDescriptorBuilder, SettingType } from '@pragmatic-tech-ai/pragmatic-component'
import type { ComponentDescriptor, JsonValue, OptionBuilder } from '@pragmatic-tech-ai/pragmatic-component'
import { CentralLoginTokenVerifier } from '@pragmatic-tech-ai/pragmatic-identity-source-pragmatic'

/** One setting as the ledger reads it: the environment variable it comes from (for a secret, the one naming the
 *  mounted secret file) and what it means. */
export class LedgerSetting
{
    public constructor(
        public readonly Option: LedgerOption,
        public readonly Name: string,
        public readonly Type: SettingType,
        public readonly Source: string,
        public readonly Description: string,
        public readonly Required: boolean = false,
        public readonly Secret: boolean = false,
        public readonly Default: JsonValue | undefined = undefined)
    {
    }
}

/** The ledger's options (groups of settings). */
export enum LedgerOption
{
    Core = 'core',
    Realm = 'realm',
    Central = 'central',
    Paddle = 'paddle',
    Platform = 'platform',
    Mail = 'mail',
}

/**
 * The component descriptor of the `pragmatic-ledger` image: the settings `LedgerSettings` reads (one table, so the
 * descriptor cannot drift from the code), its application role, its Postgres database, its two ports and health.
 * The version is the repository's (a test pins them together).
 */
export class LedgerComponent
{
    public static readonly Name = 'pragmatic-ledger'
    public static readonly Version = '0.1.11'
    /** The one application role for now (§8.1: the role list waits for the sales process). In the realm's claims it is
     *  `pragmatic-ledger:staff` (application roles are keyed by component name). */
    public static readonly StaffRole = 'staff'
    public static readonly AppPort = 8080
    public static readonly WebhookPort = 8081
    public static readonly AppPortName = 'app'
    public static readonly WebhookPortName = 'webhook'
    public static readonly HealthPath = '/healthz'
    public static readonly SandboxApiUrl = 'https://sandbox-api.paddle.com'
    /** The central login's issuer: the central realm (Sign in with Pragmatic). */
    public static readonly CentralIssuer = CentralLoginTokenVerifier.Issuer
    /** The audience of the tokens the ledger receives: the personal cabinet's client id at the central realm (the
     *  cabinet forwards its customers' ID tokens). */
    public static readonly CabinetClientId = 'pragmatic-cabinet'

    private static readonly StaffRoleDescription = 'Our staff: read and keep the commercial record (clients, people, plans, entitlements, campaigns).'
    private static readonly SourceSeparator = ': '
    private static readonly OptionDescriptions: ReadonlyMap<LedgerOption, string> = new Map([
        [LedgerOption.Core, 'Listeners, the public address of the staff UI and the ledger database.'],
        [LedgerOption.Realm, 'Staff sign-in: the ledger as an OIDC relying party of the Pragmatic tenant realm.'],
        [LedgerOption.Central, 'The central login whose ID tokens the personal cabinet forwards, and the cabinet link secret.'],
        [LedgerOption.Paddle, 'Paddle Billing: API, key and webhook secret.'],
        [LedgerOption.Platform, 'Where entitlement statements go: the platform admin console over the mesh.'],
        [LedgerOption.Mail, 'Approval email (optional, all or none): when an agent queues an approval, the configured recipients are mailed a link to it over SMTP. Best effort; the header badge and the Approvals page stay the signal.'],
    ])

    public static readonly PortSetting = new LedgerSetting(LedgerOption.Core, 'port', SettingType.Integer, 'PRAGMATIC_LEDGER_PORT', 'Port of the staff UI, its API and the ledger internal API (mesh only).', false, false, LedgerComponent.AppPort)
    public static readonly WebhookPortSetting = new LedgerSetting(LedgerOption.Core, 'webhookPort', SettingType.Integer, 'PRAGMATIC_LEDGER_WEBHOOK_PORT', 'Port of the Paddle webhook, the one route exposed publicly.', false, false, LedgerComponent.WebhookPort)
    public static readonly BindSetting = new LedgerSetting(LedgerOption.Core, 'bind', SettingType.String, 'PRAGMATIC_LEDGER_BIND', 'Address both listeners bind to (an IP address).', false, false, '0.0.0.0')
    public static readonly PublicUrlSetting = new LedgerSetting(LedgerOption.Core, 'publicUrl', SettingType.Url, 'PRAGMATIC_LEDGER_PUBLIC_URL', 'The browser-facing URL of the staff UI (https; http only on a loopback host): its host is allowed, the sign-in callback is under it, and approval links point at it.', true)
    public static readonly AllowedHostsSetting = new LedgerSetting(LedgerOption.Core, 'allowedHosts', SettingType.List, 'PRAGMATIC_LEDGER_ALLOWED_HOSTS', 'More host names the staff UI answers on (comma-separated).', false, false, [])
    public static readonly WebhookHostsSetting = new LedgerSetting(LedgerOption.Core, 'webhookHosts', SettingType.List, 'PRAGMATIC_LEDGER_WEBHOOK_HOSTS', 'Host names the webhook listener answers on (comma-separated; loopback always).', false, false, [])
    public static readonly OidcCaBundleSetting = new LedgerSetting(LedgerOption.Core, 'oidcCaBundle', SettingType.String, 'PRAGMATIC_LEDGER_OIDC_CA_BUNDLE', 'A PEM CA bundle file (a mounted config or secret file) trusted besides the public roots by the realm sign-in and the central-login verifier: a realm on a private CA.')
    public static readonly TrustedProxySetting = new LedgerSetting(LedgerOption.Core, 'trustedProxy', SettingType.Boolean, 'PRAGMATIC_LEDGER_TRUSTED_PROXY', 'Whether the ledger sits behind a trusted reverse proxy (x-forwarded-* honoured).', false, false, false)
    public static readonly DatabaseUrlSetting = new LedgerSetting(LedgerOption.Core, 'databaseUrl', SettingType.String, 'PRAGMATIC_LEDGER_DATABASE_URL_FILE', 'The ledger database URL (a mounted secret file: postgres://...).', true, true)
    public static readonly RealmIssuerSetting = new LedgerSetting(LedgerOption.Realm, 'issuer', SettingType.Url, 'PRAGMATIC_LEDGER_REALM_ISSUER', 'Issuer of the Pragmatic tenant realm.', true)
    public static readonly RealmDiscoveryUrlSetting = new LedgerSetting(LedgerOption.Realm, 'discoveryUrl', SettingType.Url, 'PRAGMATIC_LEDGER_REALM_DISCOVERY_URL', 'The realm discovery document, when not under the issuer.')
    public static readonly RealmClientIdSetting = new LedgerSetting(LedgerOption.Realm, 'clientId', SettingType.String, 'PRAGMATIC_LEDGER_REALM_CLIENT_ID', 'The ledger client id at the realm.', true)
    public static readonly RealmClientSecretSetting = new LedgerSetting(LedgerOption.Realm, 'clientSecret', SettingType.String, 'PRAGMATIC_LEDGER_REALM_CLIENT_SECRET_FILE', 'The ledger client secret at the realm (a mounted secret file).', true, true)
    public static readonly RealmSessionTokenKeySetting = new LedgerSetting(LedgerOption.Realm, 'sessionTokenKey', SettingType.String, 'PRAGMATIC_LEDGER_SESSION_TOKEN_KEY_FILE', 'The key the staff sign-in tokens are sealed under beside each session (a mounted secret file, at least 32 bytes): sign-out sends the ID token to the realm as id_token_hint, so the realm ends its single sign-on session too.', true, true)
    public static readonly RealmServiceAudienceSetting = new LedgerSetting(LedgerOption.Realm, 'serviceAudience', SettingType.String, 'PRAGMATIC_LEDGER_SERVICE_AUDIENCE', 'The audience a realm service access token for the ledger must carry (the coordinator service account the automation gate accepts): the ledger resource, default the component name.', false, false, LedgerComponent.Name)
    public static readonly CentralIssuerSetting = new LedgerSetting(LedgerOption.Central, 'issuer', SettingType.Url, 'PRAGMATIC_LEDGER_CENTRAL_ISSUER', 'Issuer of the central login (the central realm).', false, false, LedgerComponent.CentralIssuer)
    public static readonly CentralAudienceSetting = new LedgerSetting(LedgerOption.Central, 'audience', SettingType.String, 'PRAGMATIC_LEDGER_CENTRAL_AUDIENCE', 'Audience of the central-login ID tokens the ledger receives (the personal cabinet client id at the central realm).', false, false, LedgerComponent.CabinetClientId)
    public static readonly CentralLedgerApiSecretSetting = new LedgerSetting(LedgerOption.Central, 'ledgerApiSecret', SettingType.String, 'PRAGMATIC_LEDGER_API_SECRET_FILE', 'The shared secret of the personal cabinet to ledger link (a mounted secret file, at least 32 bytes).', true, true)
    public static readonly PaddleApiUrlSetting = new LedgerSetting(LedgerOption.Paddle, 'apiUrl', SettingType.Url, 'PRAGMATIC_LEDGER_PADDLE_API_URL', 'Paddle Billing API (sandbox until the contracting entity is settled).', false, false, LedgerComponent.SandboxApiUrl)
    public static readonly PaddleApiKeySetting = new LedgerSetting(LedgerOption.Paddle, 'apiKey', SettingType.String, 'PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE', 'The Paddle API key (a mounted secret file).', true, true)
    public static readonly PaddleWebhookSecretSetting = new LedgerSetting(LedgerOption.Paddle, 'webhookSecret', SettingType.String, 'PRAGMATIC_LEDGER_PADDLE_WEBHOOK_SECRET_FILE', 'The Paddle notification destination secret (a mounted secret file).', true, true)
    public static readonly PaddleWebhookToleranceSecondsSetting = new LedgerSetting(LedgerOption.Paddle, 'webhookToleranceSeconds', SettingType.Integer, 'PRAGMATIC_LEDGER_PADDLE_WEBHOOK_TOLERANCE_SECONDS', 'How old a signed webhook may be, in seconds.', false, false, 5)
    public static readonly PlatformAdminUrlSetting = new LedgerSetting(LedgerOption.Platform, 'adminUrl', SettingType.Url, 'PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL', 'The http(s) URL of the platform admin console internal API (mesh).', true)
    public static readonly PlatformEntitlementsSecretSetting = new LedgerSetting(LedgerOption.Platform, 'entitlementsSecret', SettingType.String, 'PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE', 'The shared secret of the ledger to platform admin console entitlements link (a mounted secret file, at least 32 bytes).', true, true)
    public static readonly SmtpHostSetting = new LedgerSetting(LedgerOption.Mail, 'host', SettingType.String, 'PRAGMATIC_LEDGER_SMTP_HOST', 'The SMTP server host name.')
    public static readonly SmtpPortSetting = new LedgerSetting(LedgerOption.Mail, 'port', SettingType.Integer, 'PRAGMATIC_LEDGER_SMTP_PORT', 'The SMTP server port (465 for implicit TLS, 587 for STARTTLS).')
    public static readonly SmtpTlsSetting = new LedgerSetting(LedgerOption.Mail, 'tls', SettingType.String, 'PRAGMATIC_LEDGER_SMTP_TLS', 'How the SMTP connection is secured: implicit or starttls (plaintext is not offered).')
    public static readonly SmtpUserSetting = new LedgerSetting(LedgerOption.Mail, 'user', SettingType.String, 'PRAGMATIC_LEDGER_SMTP_USER', 'The SMTP user.')
    public static readonly SmtpPasswordSetting = new LedgerSetting(LedgerOption.Mail, 'password', SettingType.String, 'PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE', 'The SMTP password (a mounted secret file).', false, true)
    public static readonly SmtpFromSetting = new LedgerSetting(LedgerOption.Mail, 'from', SettingType.String, 'PRAGMATIC_LEDGER_SMTP_FROM', 'The from address of approval mail (address or Name <address>).')
    public static readonly SmtpCaFileSetting = new LedgerSetting(LedgerOption.Mail, 'caFile', SettingType.String, 'PRAGMATIC_LEDGER_SMTP_CA_FILE', 'A PEM CA file (a mounted config or secret file) trusted besides the public roots for the SMTP server: a relay on a private CA.')
    public static readonly ApprovalNotifyToSetting = new LedgerSetting(LedgerOption.Mail, 'notifyTo', SettingType.String, 'PRAGMATIC_LEDGER_APPROVAL_NOTIFY_TO', 'Who is mailed when an agent queues an approval: an explicit address list (comma or space separated).')

    /** Settings that name a file which is not a secret (a CA bundle): it must be readable at start, and it is not
     *  mounted as a secret. */
    public static readonly FileSettings: ReadonlySet<LedgerSetting> = new Set([LedgerComponent.OidcCaBundleSetting, LedgerComponent.SmtpCaFileSetting])

    public static readonly Settings: readonly LedgerSetting[] = [
        LedgerComponent.PortSetting,
        LedgerComponent.WebhookPortSetting,
        LedgerComponent.BindSetting,
        LedgerComponent.PublicUrlSetting,
        LedgerComponent.AllowedHostsSetting,
        LedgerComponent.WebhookHostsSetting,
        LedgerComponent.TrustedProxySetting,
        LedgerComponent.OidcCaBundleSetting,
        LedgerComponent.DatabaseUrlSetting,
        LedgerComponent.RealmIssuerSetting,
        LedgerComponent.RealmDiscoveryUrlSetting,
        LedgerComponent.RealmClientIdSetting,
        LedgerComponent.RealmClientSecretSetting,
        LedgerComponent.RealmSessionTokenKeySetting,
        LedgerComponent.RealmServiceAudienceSetting,
        LedgerComponent.CentralIssuerSetting,
        LedgerComponent.CentralAudienceSetting,
        LedgerComponent.CentralLedgerApiSecretSetting,
        LedgerComponent.PaddleApiUrlSetting,
        LedgerComponent.PaddleApiKeySetting,
        LedgerComponent.PaddleWebhookSecretSetting,
        LedgerComponent.PaddleWebhookToleranceSecondsSetting,
        LedgerComponent.PlatformAdminUrlSetting,
        LedgerComponent.PlatformEntitlementsSecretSetting,
        LedgerComponent.SmtpHostSetting,
        LedgerComponent.SmtpPortSetting,
        LedgerComponent.SmtpTlsSetting,
        LedgerComponent.SmtpUserSetting,
        LedgerComponent.SmtpPasswordSetting,
        LedgerComponent.SmtpFromSetting,
        LedgerComponent.SmtpCaFileSetting,
        LedgerComponent.ApprovalNotifyToSetting,
    ]

    public static Descriptor(): ComponentDescriptor
    {
        const C = LedgerComponent
        const builder = new ComponentDescriptorBuilder(C.Name, C.Version)
        for (const option of Object.values(LedgerOption))
        {
            builder.Option(option, C.OptionDescriptions.get(option) ?? option, built => C.Settings.filter(s => s.Option === option).reduce((o, s) => C.Setting(o, s), built))
        }
        return builder
            .Role(C.StaffRole, C.StaffRoleDescription)
            .Postgres()
            .Port(C.AppPortName, C.AppPort)
            .Port(C.WebhookPortName, C.WebhookPort)
            .Health(C.AppPortName, C.HealthPath)
            .Build()
    }

    private static Setting(option: OptionBuilder, setting: LedgerSetting): OptionBuilder
    {
        return option.Setting(setting.Name, setting.Type, built =>
        {
            built.Description(setting.Source + LedgerComponent.SourceSeparator + setting.Description)
            if (setting.Required)
            {
                built.Required()
            }
            if (setting.Secret)
            {
                built.Secret()
            }
            if (setting.Default !== undefined)
            {
                built.Default(setting.Default)
            }
            return built
        })
    }
}
