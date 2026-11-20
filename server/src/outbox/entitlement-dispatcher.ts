import { EntitlementDeliveryError, EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { EntitlementReceipt } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { SqlLedgerStore } from '../store/sql-ledger-store.js'
import type { IOutboxNotifier } from '../ledger/ledger-inputs.js'

/** Sends one statement (the contract's EntitlementSender; tests may use a fake). */
export interface IStatementSender
{
    Send(statement: EntitlementStatement): Promise<EntitlementReceipt>
}

/** What one flush did. */
export class FlushResult
{
    public constructor(public readonly Delivered: number, public readonly Failed: number)
    {
    }
}

/**
 * The entitlement outbox's sender: on every notification (a statement was queued) and every interval, sends each
 * client's newest pending statement to the platform admin console and marks it delivered on any receipt (applied,
 * duplicate and stale alike: the console holds that version or a newer one). A failure is recorded on the entry (its
 * code only) and retried on the next flush. Flushes never overlap; a notification during one runs another after it.
 */
export class EntitlementDispatcher implements IOutboxNotifier
{
    public static readonly DefaultIntervalMs = 30_000
    private static readonly UnreadableCode = 'unreadable-statement'
    private static readonly FailedCode = 'failed'
    private static readonly LogPrefix = '[ledger] entitlement delivery failed: '

    private running: Promise<FlushResult> | null = null
    private again = false
    private timer: NodeJS.Timeout | null = null

    public constructor(
        private readonly store: SqlLedgerStore,
        private readonly sender: IStatementSender,
        private readonly log: (line: string) => void = line => console.error(line),
        private readonly now: () => Date = () => new Date())
    {
    }

    public Notify(): void
    {
        void this.Flush()
    }

    public Start(intervalMs: number = EntitlementDispatcher.DefaultIntervalMs): void
    {
        this.Stop()
        this.timer = setInterval(() => this.Notify(), intervalMs)
        this.timer.unref()
        this.Notify()
    }

    /** Stops the interval and waits for a flush in progress. */
    public async Stop(): Promise<void>
    {
        if (this.timer !== null)
        {
            clearInterval(this.timer)
            this.timer = null
        }
        this.again = false
        await this.running?.catch(() => undefined)
    }

    public Flush(): Promise<FlushResult>
    {
        if (this.running !== null)
        {
            this.again = true
            return this.running
        }
        this.running = this.Loop().finally(() =>
        {
            this.running = null
        })
        return this.running
    }

    private async Loop(): Promise<FlushResult>
    {
        let delivered = 0
        let failed = 0
        do
        {
            this.again = false
            const result = await this.Once()
            delivered += result.Delivered
            failed += result.Failed
        }
        while (this.again)
        return new FlushResult(delivered, failed)
    }

    private async Once(): Promise<FlushResult>
    {
        let delivered = 0
        let failed = 0
        const newest = new Map<string, { Version: number, Json: string }>()
        for (const entry of await this.store.PendingStatements())
        {
            newest.set(entry.ClientId, { Version: entry.Version, Json: entry.StatementJson })
        }
        for (const [clientId, entry] of newest)
        {
            await this.store.SupersedeBefore(clientId, entry.Version)
            const code = await this.Deliver(entry.Json)
            if (code === null)
            {
                await this.store.MarkDelivered(clientId, entry.Version, this.now())
                delivered++
            }
            else
            {
                await this.store.RecordAttempt(clientId, entry.Version, code)
                this.log(EntitlementDispatcher.LogPrefix + clientId + ' v' + entry.Version + ' ' + code)
                failed++
            }
        }
        return new FlushResult(delivered, failed)
    }

    /** null when the console took it; else the failure's code. */
    private async Deliver(json: string): Promise<string | null>
    {
        let statement: EntitlementStatement
        try
        {
            statement = EntitlementStatement.Parse(JSON.parse(json))
        }
        catch
        {
            return EntitlementDispatcher.UnreadableCode
        }
        try
        {
            await this.sender.Send(statement)
            return null
        }
        catch (err)
        {
            return err instanceof EntitlementDeliveryError ? err.Code : EntitlementDispatcher.FailedCode
        }
    }
}
