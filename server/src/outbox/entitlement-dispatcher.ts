import { EntitlementDeliveryError, EntitlementScope, EntitlementStatements } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { EntitlementReceipt, EntitlementStatement } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { SqlLedgerStore } from '../store/sql-ledger-store.js'
import type { IOutboxNotifier } from '../ledger/ledger-inputs.js'

/** Sends one statement (the contract's EntitlementSender; tests may use a fake). */
export interface IStatementSender
{
    Send(statement: EntitlementStatement): Promise<EntitlementReceipt>
}

/** What one flush did: statements delivered, failed, and left for later (still backing off after a failure). */
export class FlushResult
{
    public constructor(public readonly Delivered: number, public readonly Failed: number, public readonly Deferred: number = 0)
    {
    }
}

/** When a failed statement version may be sent again. */
class RetryState
{
    public constructor(public readonly Failures: number, public readonly NotBefore: number)
    {
    }
}

/**
 * The entitlement outbox's sender: on every notification (a statement was queued) and every interval, sends each
 * subject's (a client or a tenant, each its own version sequence) newest pending statement to the platform admin
 * console and marks it delivered on any receipt (applied, duplicate and stale alike: the console holds that version
 * or a newer one). A failure is recorded on the entry (its code only) and logged once per attempt; the version is
 * retried after a delay that doubles from 30 s up to 30 min (RetryDelayMs), so a console that is down or refuses is
 * neither hammered nor logged every interval. A newer version of the subject goes at once. The backoff is in memory:
 * a restart tries once more straight away. Flushes never overlap; a notification during one runs another after it.
 */
export class EntitlementDispatcher implements IOutboxNotifier
{
    public static readonly DefaultIntervalMs = 30_000
    private static readonly UnreadableCode = 'unreadable-statement'
    private static readonly FailedCode = 'failed'
    private static readonly LogPrefix = '[ledger] entitlement delivery failed: '
    private static readonly VersionPrefix = ' v'
    private static readonly CodeSeparator = ' '
    private static readonly RetryPrefix = ', next attempt in '
    private static readonly SecondsSuffix = ' s'
    private static readonly KeySeparator = '|'
    private static readonly SubjectSeparator = ':'
    private static readonly FirstRetryMs = 30_000
    private static readonly MaxRetryMs = 30 * 60_000
    private static readonly MsPerSecond = 1000

    private running: Promise<FlushResult> | null = null
    private again = false
    private timer: NodeJS.Timeout | null = null
    private readonly retries = new Map<string, RetryState>()

    public constructor(
        private readonly store: SqlLedgerStore,
        private readonly sender: IStatementSender,
        private readonly log: (line: string) => void = line => console.error(line),
        private readonly now: () => Date = () => new Date())
    {
    }

    /** The wait after the `failures`-th failed attempt of one version: 30 s, doubling, at most 30 min. */
    public static RetryDelayMs(failures: number): number
    {
        const doublings = Math.max(0, Math.min(failures - 1, 16))
        return Math.min(EntitlementDispatcher.FirstRetryMs * 2 ** doublings, EntitlementDispatcher.MaxRetryMs)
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
        let deferred = 0
        do
        {
            this.again = false
            const result = await this.Once()
            delivered += result.Delivered
            failed += result.Failed
            deferred += result.Deferred
        }
        while (this.again)
        return new FlushResult(delivered, failed, deferred)
    }

    private async Once(): Promise<FlushResult>
    {
        let delivered = 0
        let failed = 0
        let deferred = 0
        const newest = new Map<string, { Scope: EntitlementScope, ScopeId: string, Version: number, Json: string }>()
        for (const entry of await this.store.PendingStatements())
        {
            newest.set(EntitlementDispatcher.Subject(entry.Scope, entry.ScopeId), { Scope: entry.Scope, ScopeId: entry.ScopeId, Version: entry.Version, Json: entry.StatementJson })
        }
        const pending = new Set<string>()
        for (const [subject, entry] of newest)
        {
            const key = EntitlementDispatcher.Key(subject, entry.Version)
            pending.add(key)
            const retry = this.retries.get(key)
            if (retry !== undefined && this.now().getTime() < retry.NotBefore)
            {
                deferred++
                continue
            }
            const attemptAt = this.now().getTime()
            await this.store.SupersedeBefore(entry.Scope, entry.ScopeId, entry.Version)
            const code = await this.Deliver(entry.Json)
            if (code === null)
            {
                await this.store.MarkDelivered(entry.Scope, entry.ScopeId, entry.Version, this.now())
                this.retries.delete(key)
                delivered++
            }
            else
            {
                await this.store.RecordAttempt(entry.Scope, entry.ScopeId, entry.Version, code)
                const failures = (retry?.Failures ?? 0) + 1
                const delay = EntitlementDispatcher.RetryDelayMs(failures)
                this.retries.set(key, new RetryState(failures, attemptAt + delay))
                this.log(EntitlementDispatcher.LogPrefix + subject + EntitlementDispatcher.VersionPrefix + entry.Version + EntitlementDispatcher.CodeSeparator + code
                    + EntitlementDispatcher.RetryPrefix + delay / EntitlementDispatcher.MsPerSecond + EntitlementDispatcher.SecondsSuffix)
                failed++
            }
        }
        for (const key of [...this.retries.keys()].filter(k => !pending.has(k)))
        {
            this.retries.delete(key)
        }
        return new FlushResult(delivered, failed, deferred)
    }

    /** `scope:id` — one subject's version sequence (a client or a tenant). */
    private static Subject(scope: EntitlementScope, scopeId: string): string
    {
        return scope + EntitlementDispatcher.SubjectSeparator + scopeId
    }

    private static Key(subject: string, version: number): string
    {
        return subject + EntitlementDispatcher.KeySeparator + version
    }

    /** null when the console took it; else the failure's code. */
    private async Deliver(json: string): Promise<string | null>
    {
        let statement: EntitlementStatement
        try
        {
            statement = EntitlementStatements.Parse(JSON.parse(json))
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
