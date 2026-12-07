import { accessSync, constants as FsConstants, readFileSync, statSync } from 'node:fs'
import { AutomationLinks } from '@pragmatic-tech-ai/pragmatic-app-host'
import { SettingType } from '@pragmatic-tech-ai/pragmatic-component'
import { LedgerApprovalMail } from './ledger-approval-mail.js'
import { LedgerComponent } from './ledger-component.js'
import type { LedgerSetting } from './ledger-component.js'

/** Why the ledger refuses to start: the settings that are missing, malformed or whose secret file is unreadable or
 *  empty, named by their environment variables; never a value. */
export class LedgerSettingsError extends Error
{
    private static readonly ErrorName = 'LedgerSettingsError'
    private static readonly Prefix = 'the ledger cannot start: '
    private static readonly Separator = '; '

    public constructor(public readonly Problems: readonly string[])
    {
        super(LedgerSettingsError.Prefix + Problems.join(LedgerSettingsError.Separator))
        this.name = LedgerSettingsError.ErrorName
    }
}

type SettingValue = string | number | boolean | readonly string[]

/** The ledger's configuration, read from its environment by the table in LedgerComponent. Secret settings hold the
 *  path of a mounted secret file; the file must be readable at start. */
export class LedgerSettings
{
    private static readonly MissingPrefix = 'missing '
    private static readonly InvalidPrefix = 'invalid '
    private static readonly UnreadablePrefix = 'unreadable secret file '
    private static readonly UnreadableFilePrefix = 'unreadable file '
    private static readonly EmptyPrefix = 'empty secret file '
    private static readonly LinkBaseSuffix = ' (https, or http on a loopback host: approval links point at it)'
    private static readonly Utf8 = 'utf8'
    private static readonly ListSeparator = ','
    private static readonly TrueValues: ReadonlySet<string> = new Set(['true', '1', 'yes'])
    private static readonly FalseValues: ReadonlySet<string> = new Set(['false', '0', 'no'])
    private static readonly IntegerPattern = /^\d{1,9}$/
    private static readonly HttpProtocols: ReadonlySet<string> = new Set(['http:', 'https:'])
    private static readonly MaxPort = 65535
    private static readonly KeySeparator = '.'
    private static readonly PortSuffix = 'port'

    private constructor(
        private readonly values: ReadonlyMap<string, SettingValue>,
        /** Approval email: the SMTP settings group, off when none of it is set. */
        public readonly ApprovalMail: LedgerApprovalMail)
    {
    }

    /** Reads every setting; throws LedgerSettingsError naming each problem. */
    public static FromEnvironment(env: Readonly<Record<string, string | undefined>>): LedgerSettings
    {
        const values = new Map<string, SettingValue>()
        const problems: string[] = []
        const rawOf = (setting: LedgerSetting): string => env[setting.Source]?.trim() ?? ''
        for (const setting of LedgerComponent.Settings)
        {
            const raw = rawOf(setting)
            if (raw === '')
            {
                if (setting.Required)
                {
                    problems.push(LedgerSettings.MissingPrefix + setting.Source)
                }
                else if (setting.Default !== undefined)
                {
                    values.set(LedgerSettings.Key(setting), setting.Default as SettingValue)
                }
                continue
            }
            const value = LedgerSettings.Parse(setting, raw)
            if (value === undefined)
            {
                problems.push(LedgerSettings.InvalidPrefix + setting.Source)
                continue
            }
            if (setting.Secret && !LedgerSettings.Readable(raw))
            {
                problems.push(LedgerSettings.UnreadablePrefix + setting.Source)
                continue
            }
            if (setting.Secret && LedgerSettings.Blank(raw))
            {
                problems.push(LedgerSettings.EmptyPrefix + setting.Source)
                continue
            }
            if (LedgerComponent.FileSettings.has(setting) && !LedgerSettings.Readable(raw))
            {
                problems.push(LedgerSettings.UnreadableFilePrefix + setting.Source)
                continue
            }
            if (setting === LedgerComponent.PublicUrlSetting && !LedgerSettings.IsLinkBase(raw))
            {
                problems.push(LedgerSettings.InvalidPrefix + setting.Source + LedgerSettings.LinkBaseSuffix)
                continue
            }
            values.set(LedgerSettings.Key(setting), value)
        }
        const mail = LedgerApprovalMail.Read(rawOf, setting => values.get(LedgerSettings.Key(setting)), problems)
        if (problems.length > 0)
        {
            throw new LedgerSettingsError(problems)
        }
        return new LedgerSettings(values, mail)
    }

    public get Port(): number { return this.Number(LedgerComponent.PortSetting) }
    public get WebhookPort(): number { return this.Number(LedgerComponent.WebhookPortSetting) }
    public get Bind(): string { return this.Text(LedgerComponent.BindSetting) }
    public get PublicUrl(): URL { return new URL(this.Text(LedgerComponent.PublicUrlSetting)) }
    public get AllowedHosts(): readonly string[] { return this.List(LedgerComponent.AllowedHostsSetting) }
    public get WebhookHosts(): readonly string[] { return this.List(LedgerComponent.WebhookHostsSetting) }
    public get TrustedProxy(): boolean { return this.Flag(LedgerComponent.TrustedProxySetting) }
    public get OidcCaBundleFile(): string | undefined { return this.OptionalText(LedgerComponent.OidcCaBundleSetting) }
    public get DatabaseUrlFile(): string { return this.Text(LedgerComponent.DatabaseUrlSetting) }
    public get RealmIssuer(): string { return this.Text(LedgerComponent.RealmIssuerSetting) }
    public get RealmDiscoveryUrl(): string | undefined { return this.OptionalText(LedgerComponent.RealmDiscoveryUrlSetting) }
    public get RealmClientId(): string { return this.Text(LedgerComponent.RealmClientIdSetting) }
    public get RealmClientSecretFile(): string { return this.Text(LedgerComponent.RealmClientSecretSetting) }
    public get SessionTokenKeyFile(): string { return this.Text(LedgerComponent.RealmSessionTokenKeySetting) }
    public get ServiceAudience(): string { return this.Text(LedgerComponent.RealmServiceAudienceSetting) }
    public get CentralIssuer(): string { return this.Text(LedgerComponent.CentralIssuerSetting) }
    public get CentralAudience(): string { return this.Text(LedgerComponent.CentralAudienceSetting) }
    public get LedgerApiSecretFile(): string { return this.Text(LedgerComponent.CentralLedgerApiSecretSetting) }
    public get PaddleApiUrl(): string { return this.Text(LedgerComponent.PaddleApiUrlSetting) }
    public get PaddleApiKeyFile(): string { return this.Text(LedgerComponent.PaddleApiKeySetting) }
    public get PaddleWebhookSecretFile(): string { return this.Text(LedgerComponent.PaddleWebhookSecretSetting) }
    public get WebhookToleranceSeconds(): number { return this.Number(LedgerComponent.PaddleWebhookToleranceSecondsSetting) }
    public get PlatformAdminUrl(): string { return this.Text(LedgerComponent.PlatformAdminUrlSetting) }
    public get EntitlementsSecretFile(): string { return this.Text(LedgerComponent.PlatformEntitlementsSecretSetting) }

    private static Parse(setting: LedgerSetting, raw: string): SettingValue | undefined
    {
        const S = LedgerSettings
        switch (setting.Type)
        {
            case SettingType.Integer:
            {
                if (!S.IntegerPattern.test(raw))
                {
                    return undefined
                }
                const value = Number(raw)
                const isPort = setting.Name.toLowerCase().endsWith(S.PortSuffix)
                return isPort && (value < 1 || value > S.MaxPort) ? undefined : value
            }
            case SettingType.Boolean:
                return S.TrueValues.has(raw.toLowerCase()) ? true : S.FalseValues.has(raw.toLowerCase()) ? false : undefined
            case SettingType.Url:
                return S.IsHttpUrl(raw) ? raw : undefined
            case SettingType.List:
                return raw.split(S.ListSeparator).map(part => part.trim()).filter(part => part.length > 0)
            default:
                return raw
        }
    }

    private static IsHttpUrl(raw: string): boolean
    {
        try
        {
            return LedgerSettings.HttpProtocols.has(new URL(raw).protocol)
        }
        catch
        {
            return false
        }
    }

    /** The public URL's origin is the approval link base: https, or http on a loopback host (local development). */
    private static IsLinkBase(raw: string): boolean
    {
        try
        {
            new AutomationLinks(new URL(raw).origin)
            return true
        }
        catch
        {
            return false
        }
    }

    /** A secret file holding nothing but whitespace: no secret at all. */
    private static Blank(path: string): boolean
    {
        try
        {
            return readFileSync(path, LedgerSettings.Utf8).trim() === ''
        }
        catch
        {
            return true
        }
    }

    private static Readable(path: string): boolean
    {
        try
        {
            accessSync(path, FsConstants.R_OK)
            return statSync(path).isFile()
        }
        catch
        {
            return false
        }
    }

    private static Key(setting: LedgerSetting): string
    {
        return setting.Option + LedgerSettings.KeySeparator + setting.Name
    }

    private Value(setting: LedgerSetting): SettingValue | undefined
    {
        return this.values.get(LedgerSettings.Key(setting))
    }

    private Text(setting: LedgerSetting): string
    {
        return String(this.Value(setting) ?? '')
    }

    private OptionalText(setting: LedgerSetting): string | undefined
    {
        const value = this.Value(setting)
        return value === undefined ? undefined : String(value)
    }

    private Number(setting: LedgerSetting): number
    {
        return Number(this.Value(setting))
    }

    private Flag(setting: LedgerSetting): boolean
    {
        return this.Value(setting) === true
    }

    private List(setting: LedgerSetting): readonly string[]
    {
        const value = this.Value(setting)
        return Array.isArray(value) ? value : []
    }
}
