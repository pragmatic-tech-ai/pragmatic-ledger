import { LedgerSettings, LedgerSettingsError } from '../config/ledger-settings.js'
import { LedgerComponent } from '../config/ledger-component.js'
import { LedgerApplication } from './ledger-application.js'

/**
 * The `pragmatic-ledgerd` process: reads its settings (refusing to start, exit 78, when a setting or secret file is
 * missing or malformed, or the SMTP settings group is partly set), logs whether approval email is on, composes the
 * ledger, listens, and on SIGTERM / SIGINT stops cleanly. Resolves with the exit code once it has stopped.
 */
export class LedgerDaemon
{
    public static readonly ConfigExitCode = 78
    public static readonly FailedExitCode = 1
    private static readonly OkExitCode = 0
    private static readonly Signals: readonly NodeJS.Signals[] = ['SIGTERM', 'SIGINT']
    private static readonly ListeningPrefix = ' listening: app '
    private static readonly WebhookInfix = ', webhook '
    private static readonly StoppingMessage = ' stopping'
    private static readonly FailedPrefix = ' failed to start: '
    private static readonly Colon = ':'
    private static readonly Space = ' '

    public static async Run(env: Readonly<Record<string, string | undefined>>): Promise<number>
    {
        const D = LedgerDaemon
        let settings: LedgerSettings
        try
        {
            settings = LedgerSettings.FromEnvironment(env)
        }
        catch (err)
        {
            console.error(err instanceof LedgerSettingsError ? err.message : String(err))
            return D.ConfigExitCode
        }
        console.log(LedgerComponent.Name + D.Space + settings.ApprovalMail.StartupLine)
        let app: LedgerApplication
        try
        {
            app = await LedgerApplication.Compose(settings)
            await app.Start()
        }
        catch (err)
        {
            console.error(LedgerComponent.Name + D.FailedPrefix + (err instanceof Error ? err.message : String(err)))
            return D.FailedExitCode
        }
        console.log(LedgerComponent.Name + D.ListeningPrefix + settings.Bind + D.Colon + settings.Port + D.WebhookInfix + settings.Bind + D.Colon + settings.WebhookPort)
        await new Promise<void>(resolve =>
        {
            for (const signal of D.Signals)
            {
                process.once(signal, () => resolve())
            }
        })
        console.log(LedgerComponent.Name + D.StoppingMessage)
        await app.Stop()
        return D.OkExitCode
    }
}
