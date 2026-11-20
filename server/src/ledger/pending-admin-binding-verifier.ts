import { BadRequestProblem } from '@pragmatic-tech-ai/pragmatic-app-host'
import { CentralLoginSubject, CentralLoginSubjectVerifier } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import type { IRealmTokenVerifier, RealmTokenPrincipal } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'

/** What binds a pending customer admin (LedgerService). */
export interface IPendingAdminBinder
{
    BindPendingAdmin(subject: CentralLoginSubject): Promise<string | null>
}

/**
 * The central-login token verifier of the ledger internal API, binding pending customer admins on the way: when a
 * verified token carries an email the central login marks verified, the account is offered to the ledger, which binds
 * a customer admin staff named by that email (and issuer) to its subject. The principal is answered unchanged, so
 * the contract's CentralLoginSubjectVerifier and every customer call work as before. A failed binding is logged (its
 * message, never the email) and does not fail the call; the next call tries again. An account whose email is not a
 * well-formed central-login email is not bound (the subject verifier refuses its calls anyway) and not logged.
 */
export class PendingAdminBindingVerifier implements IRealmTokenVerifier
{
    private static readonly LogPrefix = '[ledger] binding a pending customer admin failed: '

    public constructor(
        private readonly tokens: IRealmTokenVerifier,
        private readonly binder: IPendingAdminBinder,
        private readonly log: (line: string) => void = line => console.error(line))
    {
    }

    /** The ledger internal API's customer verifier: the contract's subject verifier over this binding verifier. */
    public static CustomerVerifier(tokens: IRealmTokenVerifier, binder: IPendingAdminBinder): CentralLoginSubjectVerifier
    {
        return new CentralLoginSubjectVerifier(new PendingAdminBindingVerifier(tokens, binder))
    }

    /** The central-login subject, or null when the contract finds it malformed. */
    private static SubjectOf(issuer: string, subject: string, email: string): CentralLoginSubject | null
    {
        try
        {
            return CentralLoginSubject.Of(issuer, subject, email)
        }
        catch (err)
        {
            if (err instanceof BadRequestProblem)
            {
                return null
            }
            throw err
        }
    }

    public async Verify(token: string): Promise<RealmTokenPrincipal | undefined>
    {
        const principal = await this.tokens.Verify(token)
        if (principal !== undefined && principal.EmailVerified && principal.Email !== undefined)
        {
            await this.Bind(principal.Issuer, principal.Subject, principal.Email)
        }
        return principal
    }

    private async Bind(issuer: string, subject: string, email: string): Promise<void>
    {
        const account = PendingAdminBindingVerifier.SubjectOf(issuer, subject, email)
        if (account === null)
        {
            return
        }
        try
        {
            await this.binder.BindPendingAdmin(account)
        }
        catch (err)
        {
            this.log(PendingAdminBindingVerifier.LogPrefix + (err instanceof Error ? err.message : String(err)))
        }
    }
}
