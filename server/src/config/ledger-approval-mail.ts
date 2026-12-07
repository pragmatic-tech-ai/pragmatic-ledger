import type { IApprovalNotifier } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ApprovalMailNotifier, RecipientList, SmtpMailSender, SmtpSettings } from '@pragmatic-tech-ai/pragmatic-mail'
import type { IMailSender } from '@pragmatic-tech-ai/pragmatic-mail'
import { LedgerComponent } from './ledger-component.js'
import type { LedgerSetting } from './ledger-component.js'

/**
 * The ledger's approval email: the SMTP settings group (all or none) turned into the approval-queued notifier, or into
 * nothing. None set: approval email is off and the header badge and the Approvals page stay the signal. Some but not
 * all set: a startup configuration error naming each missing setting. All set: the SMTP settings (the password read
 * from its secret file) and the recipient list; their errors are startup errors and never carry the password or the
 * list. Mail is best effort: a failed send is logged by the host and never touches the request (app-host's seam).
 */
export class LedgerApprovalMail
{
    /** The console title approval mail names. */
    public static readonly ConsoleTitle = 'Pragmatic ledger'
    /** Approval email is off. */
    public static readonly Off = new LedgerApprovalMail(undefined, undefined)

    /** The settings the group needs, every one or none (the CA file is optional within it). */
    private static readonly Needed: readonly LedgerSetting[] = [
        LedgerComponent.SmtpHostSetting,
        LedgerComponent.SmtpPortSetting,
        LedgerComponent.SmtpTlsSetting,
        LedgerComponent.SmtpUserSetting,
        LedgerComponent.SmtpPasswordSetting,
        LedgerComponent.SmtpFromSetting,
        LedgerComponent.ApprovalNotifyToSetting,
    ]
    private static readonly Group: readonly LedgerSetting[] = [...LedgerApprovalMail.Needed, LedgerComponent.SmtpCaFileSetting]
    private static readonly OffLine = 'approval email: off (no SMTP settings)'
    private static readonly OnPrefix = 'approval email: on ('
    private static readonly OneRecipientSuffix = ' recipient)'
    private static readonly RecipientsSuffix = ' recipients)'
    private static readonly MissingPrefix = 'missing '
    private static readonly AllOrNoneSuffix = ' (the SMTP settings are all or none)'
    private static readonly InvalidSmtpPrefix = 'invalid SMTP settings: '
    private static readonly InvalidPrefix = 'invalid '
    private static readonly ProblemSeparator = ': '
    private static readonly UnknownFailure = 'unknown failure'

    private constructor(
        public readonly Smtp: SmtpSettings | undefined,
        public readonly Recipients: RecipientList | undefined)
    {
    }

    /**
     * Reads the group. `raw` answers a setting's trimmed environment value ('' when unset); `parsed` its value once
     * the setting's own checks passed (undefined when they did not: that problem is already recorded). Each problem of
     * the group is pushed onto `problems`; the answer is Off unless the whole group is present and valid.
     */
    public static Read(raw: (setting: LedgerSetting) => string, parsed: (setting: LedgerSetting) => unknown, problems: string[]): LedgerApprovalMail
    {
        const M = LedgerApprovalMail
        if (M.Group.every(setting => raw(setting) === ''))
        {
            return M.Off
        }
        const missing = M.Needed.filter(setting => raw(setting) === '')
        if (missing.length > 0)
        {
            problems.push(...missing.map(setting => M.MissingPrefix + setting.Source + M.AllOrNoneSuffix))
            return M.Off
        }
        if (M.Group.some(setting => raw(setting) !== '' && parsed(setting) === undefined))
        {
            return M.Off
        }
        const C = LedgerComponent
        let smtp: SmtpSettings | undefined
        let recipients: RecipientList | undefined
        try
        {
            smtp = SmtpSettings.FromValues({
                Host: raw(C.SmtpHostSetting),
                Port: raw(C.SmtpPortSetting),
                Tls: raw(C.SmtpTlsSetting),
                User: raw(C.SmtpUserSetting),
                PasswordFile: raw(C.SmtpPasswordSetting),
                From: raw(C.SmtpFromSetting),
                CaFile: raw(C.SmtpCaFileSetting) === '' ? undefined : raw(C.SmtpCaFileSetting),
            })
        }
        catch (err)
        {
            problems.push(M.InvalidSmtpPrefix + M.MessageOf(err))
        }
        try
        {
            recipients = RecipientList.Parse(raw(C.ApprovalNotifyToSetting))
        }
        catch (err)
        {
            problems.push(M.InvalidPrefix + C.ApprovalNotifyToSetting.Source + M.ProblemSeparator + M.MessageOf(err))
        }
        return smtp === undefined || recipients === undefined ? M.Off : new LedgerApprovalMail(smtp, recipients)
    }

    /** The one startup line: off, or on with the recipient count (never an address, the server or the user). */
    public get StartupLine(): string
    {
        const M = LedgerApprovalMail
        if (this.Recipients === undefined)
        {
            return M.OffLine
        }
        const count = this.Recipients.Addresses.length
        return M.OnPrefix + count + (count === 1 ? M.OneRecipientSuffix : M.RecipientsSuffix)
    }

    /** The approval-queued notifier (mail over SMTP, or over `sender` when a test injects one); undefined when off. */
    public Notifier(sender?: IMailSender): IApprovalNotifier | undefined
    {
        if (this.Smtp === undefined || this.Recipients === undefined)
        {
            return undefined
        }
        return new ApprovalMailNotifier(sender ?? new SmtpMailSender(this.Smtp), this.Recipients, LedgerApprovalMail.ConsoleTitle)
    }

    /** The message of a pragmatic-mail construction error: it names the field (or the position), never the password
     *  or the list. */
    private static MessageOf(err: unknown): string
    {
        return err instanceof Error ? err.message : LedgerApprovalMail.UnknownFailure
    }
}
