import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import {
    AutomationPrincipal,
    SessionClaims,
    SessionPolicy,
    SessionRecord,
    type IServiceTokenAuthenticator,
} from '@pragmatic-tech-ai/pragmatic-app-host'
import { RealmRoleClaims } from '@pragmatic-tech-ai/pragmatic-identity'
import { RealmTokenVerifier, type IHttpClient } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'
import type { LedgerSettings } from '../config/ledger-settings.js'

/**
 * Where the ledger verifies a realm-issued service access token: the staff realm issuer and its discovery document
 * (the same realm that signs staff in), the audience the token must carry (the ledger's resource — its component name
 * by default), and an optional private-CA bundle or injected HTTP client (tests). The staff realm issuer is mandatory
 * ledger config already, so the bearer is always constructible; only the audience is net-new.
 */
export class LedgerServiceBearerSettings
{
    private static readonly DiscoverySuffix = '/.well-known/openid-configuration'
    private static readonly TrailingSlash = /\/+$/

    public constructor(
        public readonly Issuer: string,
        public readonly DiscoveryUrl: string,
        public readonly Audience: string,
        public readonly CaBundleFile: string | undefined,
        public readonly Http: IHttpClient | undefined)
    {
    }

    /** The service bearer option from the ledger settings: the staff realm's issuer, discovery URL and CA bundle, the
     *  service audience (PRAGMATIC_LEDGER_SERVICE_AUDIENCE, defaulting to the component name), and the realm HTTP seam
     *  (tests). */
    public static Of(settings: LedgerSettings, http: IHttpClient | undefined): LedgerServiceBearerSettings
    {
        const discovery = settings.RealmDiscoveryUrl ?? settings.RealmIssuer.replace(LedgerServiceBearerSettings.TrailingSlash, '') + LedgerServiceBearerSettings.DiscoverySuffix
        return new LedgerServiceBearerSettings(settings.RealmIssuer, discovery, settings.ServiceAudience, settings.OidcCaBundleFile, http)
    }
}

/**
 * The ledger's service-token authenticator: it reads an `authorization: Bearer <jwt>` header, verifies the token as a
 * realm service access token (RFC 9068 `at+jwt`, the ledger's audience, ES256/RS256 on the realm's keys, 60 s skew),
 * and turns it into a transient automation SessionRecord — Subject `agent:<id>`, the ledger `app_roles` the token
 * grants (by bare name, as the OIDC sign-in keeps them), marked a service principal, and NO email, so the audit names
 * it `agent:<id>` and never the owner. A request bearing no service token (no/other `authorization`, an unverifiable
 * token, or a token whose `pragmatic_principal` is not `service`) yields null, so the gate falls through to its cookie
 * path. Only a bearer that is a JWT whose JOSE header says `typ: at+jwt` is a service-token candidate and goes to the
 * realm: the cabinet's opaque link secret and a customer ID token are never sent there, so an unreachable staff realm
 * cannot fail their calls.
 */
export class LedgerServiceBearer implements IServiceTokenAuthenticator
{
    private static readonly TokenType = 'at+jwt'
    private static readonly ClockSkewSeconds = 60
    private static readonly AuthorizationHeader = 'authorization'
    private static readonly BearerPrefix = 'bearer '
    private static readonly ServiceValue = 'service'
    private static readonly PrincipalClaim = 'pragmatic_principal'
    private static readonly ServiceSubjectPrefix = 'service:'
    private static readonly IssuedAtClaim = 'iat'
    private static readonly ExpiresAtClaim = 'exp'
    private static readonly JwtIdClaim = 'jti'
    private static readonly MsPerSecond = 1000
    private static readonly JwtSegments = 3
    private static readonly SegmentSeparator = '.'
    private static readonly TypeHeader = 'typ'
    private static readonly MediaTypePrefix = 'application/'
    private static readonly Base64Url = 'base64url'

    private readonly verifier: RealmTokenVerifier
    private readonly resource: string

    public constructor(public readonly Settings: LedgerServiceBearerSettings)
    {
        this.resource = Settings.Audience
        this.verifier = new RealmTokenVerifier({
            Issuer: Settings.Issuer,
            DiscoveryUrl: Settings.DiscoveryUrl,
            Audience: [Settings.Audience],
            Type: LedgerServiceBearer.TokenType,
            ClockSkewSeconds: LedgerServiceBearer.ClockSkewSeconds,
            Http: Settings.Http,
            CaBundleFile: Settings.CaBundleFile,
        })
    }

    public async Authenticate(req: IncomingMessage): Promise<SessionRecord | null>
    {
        const token = LedgerServiceBearer.BearerToken(req)
        if (token === null || !LedgerServiceBearer.IsServiceTokenCandidate(token))
        {
            return null
        }
        const principal = await this.verifier.Verify(token)
        if (principal === undefined)
        {
            return null
        }
        if (principal.Claims[LedgerServiceBearer.PrincipalClaim] !== LedgerServiceBearer.ServiceValue)
        {
            return null
        }
        const clientId = principal.AuthorizedParty ?? LedgerServiceBearer.StripServicePrefix(principal.Subject)
        const roles = principal.Roles.RolesOf(this.resource)
        const claims = AutomationPrincipal.Mark(SessionClaims.From({ [RealmRoleClaims.AppRolesClaim]: roles }))
        const issuedAt = LedgerServiceBearer.DateOf(principal.Claims[LedgerServiceBearer.IssuedAtClaim]) ?? new Date()
        const expiresAt = LedgerServiceBearer.DateOf(principal.Claims[LedgerServiceBearer.ExpiresAtClaim]) ?? issuedAt
        const id = typeof principal.Claims[LedgerServiceBearer.JwtIdClaim] === 'string' ? principal.Claims[LedgerServiceBearer.JwtIdClaim] as string : randomUUID()
        const policy = new SessionPolicy(Math.max(expiresAt.getTime() - issuedAt.getTime(), 0))
        return new SessionRecord(id, AutomationPrincipal.ActorFor(clientId), claims, issuedAt, expiresAt, new Date(), policy)
    }

    /** The bearer token on the `authorization` header, or null when it is absent or not a `Bearer` credential. */
    private static BearerToken(req: IncomingMessage): string | null
    {
        const header = req.headers[LedgerServiceBearer.AuthorizationHeader]
        const value = Array.isArray(header) ? header[0] : header
        if (value === undefined || !value.toLowerCase().startsWith(LedgerServiceBearer.BearerPrefix))
        {
            return null
        }
        const token = value.slice(LedgerServiceBearer.BearerPrefix.length).trim()
        return token.length === 0 ? null : token
    }

    /** True when the bearer is a JWT whose JOSE header carries `typ: at+jwt` (or `application/at+jwt`), read without
     *  verification: only such a token is worth the realm's keys. An opaque secret or another JWT type is not. */
    public static IsServiceTokenCandidate(token: string): boolean
    {
        const segments = token.split(LedgerServiceBearer.SegmentSeparator)
        if (segments.length !== LedgerServiceBearer.JwtSegments)
        {
            return false
        }
        try
        {
            const header: unknown = JSON.parse(Buffer.from(segments[0] as string, LedgerServiceBearer.Base64Url).toString())
            const type = typeof header === 'object' && header !== null ? (header as Record<string, unknown>)[LedgerServiceBearer.TypeHeader] : undefined
            if (typeof type !== 'string')
            {
                return false
            }
            const bare = type.toLowerCase().startsWith(LedgerServiceBearer.MediaTypePrefix) ? type.slice(LedgerServiceBearer.MediaTypePrefix.length) : type
            return bare.toLowerCase() === LedgerServiceBearer.TokenType
        }
        catch
        {
            return false
        }
    }

    private static StripServicePrefix(subject: string): string
    {
        return subject.startsWith(LedgerServiceBearer.ServiceSubjectPrefix) ? subject.slice(LedgerServiceBearer.ServiceSubjectPrefix.length) : subject
    }

    private static DateOf(claim: unknown): Date | undefined
    {
        return typeof claim === 'number' ? new Date(claim * LedgerServiceBearer.MsPerSecond) : undefined
    }
}
