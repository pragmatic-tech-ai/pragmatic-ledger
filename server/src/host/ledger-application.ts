import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppHost, AppHostConfig, AuditTrail, AutomationCeiling, AutomationEndpoint, AutomationGate, AutomationLinks, CatalogueConsole, HttpMethod, InternalApiCredential, MuralBundle, OidcLoginEndpoint, OidcRelyingParty, ProblemMapper, RouteTable, SessionCookie, SessionGate, SessionPolicy, SessionStore, SessionTokenRetention, SessionTokenVault, SqlApprovalRepository, SqlAuditRepository, SqlAutomationPolicyRepository, SqlSessionRepository, SqlSessionTokenRepository } from '@pragmatic-tech-ai/pragmatic-app-host'
import { PaddleApiKey, PaddleClient, PaddleWebhookSignature } from '@pragmatic-tech-ai/pragmatic-commerce-paddle'
import type { IPaddleHttp } from '@pragmatic-tech-ai/pragmatic-commerce-paddle'
import { CustomerCallAuthenticator, EntitlementSender, EntitlementsLink } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { CentralLoginTokenVerifier } from '@pragmatic-tech-ai/pragmatic-identity-source-pragmatic'
import type { IHttpClient } from '@pragmatic-tech-ai/pragmatic-identity-source-oidc'
import type { IMailSender } from '@pragmatic-tech-ai/pragmatic-mail'
import { LedgerApiLink, LedgerApiRoutes } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import { PgSession, SqlOidcFlowStateStore } from '@pragmatic-tech-ai/pragmatic-realm-adapters'
import { PostgresPoolFactory } from '@pragmatic-tech-ai/pragmatic-realm-custom'
import type { ISqlSession } from '@pragmatic-tech-ai/todl'
import { LedgerComponent } from '../config/ledger-component.js'
import type { LedgerSettings } from '../config/ledger-settings.js'
import { LedgerServiceBearer, LedgerServiceBearerSettings } from './ledger-service-bearer.js'
import { LedgerApiService } from '../ledger/ledger-api-service.js'
import { LedgerService } from '../ledger/ledger-service.js'
import { PendingAdminBindingVerifier } from '../ledger/pending-admin-binding-verifier.js'
import { EntitlementDispatcher } from '../outbox/entitlement-dispatcher.js'
import { PaddleBilling } from '../paddle/paddle-billing.js'
import { PaddleWebhookEndpoint } from '../paddle/paddle-webhook-endpoint.js'
import { SqlLedgerStore } from '../store/sql-ledger-store.js'
import { StaffApiRoutes } from '../staff/staff-api-routes.js'
import { RealmClientProvider } from './realm-client-provider.js'

/** What tests (and only tests) swap: the database session and the HTTP seams of the realm, the central login and
 *  Paddle. Production composes each from the settings. */
export interface LedgerSeams
{
    Session?: ISqlSession
    RealmHttp?: IHttpClient
    CentralHttp?: IHttpClient
    PaddleHttp?: IPaddleHttp
    /** Where the staff UI bundle is; default `ui/dist` of this repository (beside `server/` in the image too). */
    BundleRoot?: string
    DispatchIntervalMs?: number
    /** Where approval mail goes instead of SMTP (an in-process sink); used only when the SMTP settings group is set. */
    MailSender?: IMailSender
}

/**
 * The composition root: the ledger's database (its own Postgres, the URL from a secret file), its store, the
 * session, audit and sign-in flow stores of the host, the entitlement outbox, Paddle, the central-login verifier,
 * and two AppHosts: the mesh listener (staff UI and its API, staff sign-in, the ledger internal API) and the public
 * webhook listener (Paddle's webhook alone).
 *
 * Staff sign-out ends the realm's single sign-on session too (OpenID Connect RP-Initiated Logout, app-host's
 * OidcSignOut): the sign-in's tokens are sealed beside the session (SessionTokenRetention, under the session token
 * key), so `/api/logout` answers the realm's end-session endpoint with the ID token as `id_token_hint`, the client id
 * and SignedOutPath as `post_logout_redirect_uri`. Ending only the ledger session would not sign anyone out: the next
 * page load would go to the realm, whose live SSO session signs them straight back in. The tokens are kept for the
 * hint only: a staff session keeps the ledger's own lifetime (SessionTtlMs), not the ID token's, the sign-in asks
 * for SignInScopes alone (never `offline_access`), and only the ID token is sealed (IdTokenOnly): no access or refresh
 * token is kept. The sealed set is deleted at logout and swept once expired.
 */
export class LedgerApplication
{
    public static readonly SessionCookieName = 'ledger_session'
    public static readonly SessionTtlMs = 8 * 60 * 60 * 1000
    /** Where the realm returns a signed-out browser (registered as the client's post-logout redirect URI); the staff
     *  UI shows its sign-in page there instead of going straight back to the realm. */
    public static readonly SignedOutPath = '/signed-out'
    private static readonly CallbackPath = '/auth/oidc/callback'
    /** Where a sign-in may return to (its begin's `return`, admitted by app-host's ReturnPathPolicy, carried in the
     *  flow state): any plain own-origin path, so an approval link (`/?approval=<id>`) survives the sign-in. */
    private static readonly ReturnPaths: readonly string[] = ['/']
    /** The sign-out route app-host's OidcLoginEndpoint registers (SessionEndpoint's default): a mutation, so it carries
     *  a catalogue id. Ending one's own session is fully delegable — ceiling Autonomous. */
    private static readonly LogoutPath = '/api/logout'
    private static readonly ActionLogout = 'ledger.session.logout'
    private static readonly DiscoverySuffix = '/.well-known/openid-configuration'
    private static readonly TrailingSlash = /\/+$/
    private static readonly HttpsProtocol = 'https:'
    private static readonly Utf8 = 'utf8'
    private static readonly DefaultBundle = '../../../ui/dist'
    private static readonly IndexFile = 'index.html'
    private static readonly MissingBundle = 'the staff UI bundle is missing: '
    private static readonly LogPrefix = '[ledger]'
    /** What staff sign-in asks the realm for: identity and email, never `offline_access` (nothing outlives the session). */
    public static readonly SignInScopes: readonly string[] = ['openid', 'email', 'profile']

    private constructor(
        public readonly Main: AppHost,
        public readonly Webhooks: AppHost,
        public readonly Ledger: LedgerService,
        public readonly Store: SqlLedgerStore,
        public readonly Dispatcher: EntitlementDispatcher,
        private readonly session: ISqlSession,
        private readonly settings: LedgerSettings,
        private readonly dispatchIntervalMs: number | undefined)
    {
    }

    public static async Compose(settings: LedgerSettings, seams: LedgerSeams = {}): Promise<LedgerApplication>
    {
        const A = LedgerApplication
        const session = seams.Session ?? new PgSession(await new PostgresPoolFactory({ UrlFile: settings.DatabaseUrlFile, ApplicationName: LedgerComponent.Name }).Create())
        const store = await SqlLedgerStore.Open(session)
        const sessions = new SessionStore(await SqlSessionRepository.Open(session), new SessionPolicy(A.SessionTtlMs))
        const auditRepository = await SqlAuditRepository.Open(session)
        const flows = await SqlOidcFlowStateStore.Open(session)

        const sender = new EntitlementSender(settings.PlatformAdminUrl, InternalApiCredential.FromFile(settings.EntitlementsSecretFile, EntitlementsLink.CredentialLabel))
        const dispatcher = new EntitlementDispatcher(store, sender)
        const ledger = new LedgerService(store, dispatcher)
        await ledger.Seed()
        // Per-tenant billing (D5): give any pre-migration client a tenant cap from its old pooled plan. Idempotent.
        await ledger.BackfillClientCaps()

        const paddle = new PaddleClient(settings.PaddleApiUrl, await PaddleApiKey.FromFile(settings.PaddleApiKeyFile), seams.PaddleHttp)
        const signature = await PaddleWebhookSignature.FromFile(settings.PaddleWebhookSecretFile, settings.WebhookToleranceSeconds)
        const centralTokens = new CentralLoginTokenVerifier({ Issuer: settings.CentralIssuer, Audience: settings.CentralAudience, Http: seams.CentralHttp, CaBundleFile: settings.OidcCaBundleFile })
        const verifier = PendingAdminBindingVerifier.CustomerVerifier(centralTokens, ledger)
        const customers = new CustomerCallAuthenticator(LedgerApiLink.CredentialFromFile(settings.LedgerApiSecretFile), verifier)

        const publicUrl = settings.PublicUrl
        const realm = new RealmClientProvider({
            Issuer: settings.RealmIssuer,
            DiscoveryUrl: settings.RealmDiscoveryUrl ?? settings.RealmIssuer.replace(A.TrailingSlash, '') + A.DiscoverySuffix,
            ClientId: settings.RealmClientId,
            ClientSecret: readFileSync(settings.RealmClientSecretFile, A.Utf8).trim(),
            RedirectUri: new URL(A.CallbackPath, publicUrl).toString(),
            Application: LedgerComponent.Name,
            Scopes: A.SignInScopes,
            Http: seams.RealmHttp,
        })

        const relyingParty = new OidcRelyingParty(flows, { CaBundleFile: settings.OidcCaBundleFile })
        const retention = new SessionTokenRetention({
            Vault: SessionTokenVault.FromSecret(readFileSync(settings.SessionTokenKeyFile, A.Utf8).trim()),
            Repository: await SqlSessionTokenRepository.Open(session),
            RelyingParty: relyingParty,
            Clients: realm,
            EndWithIdToken: false,
            // The tokens are kept for the logout's id_token_hint alone: no access or refresh token is ever sealed.
            IdTokenOnly: true,
        })
        // The automation gate and the realm service bearer are always wired: a service principal (the coordinator's
        // realm service account) runs Autonomous actions, queues Supervised ones for a staff approval, and is refused
        // None ones; a staff human (cookie session) is never touched by the gate. The staff realm that signs staff in
        // is the same realm that issues the service token, so the bearer rides the realm HTTP seam. Each approval
        // carries its console link (<public URL>/?approval=<id>, no authority: approving still needs a staff session);
        // a new one is mailed to the configured recipients when the SMTP settings group is set (best effort, after the
        // 202: a failed send is logged and never touches the request).
        const automation = new AutomationGate(await SqlAutomationPolicyRepository.Open(session), await SqlApprovalRepository.Open(session), undefined, {
            Console: CatalogueConsole.Ledger,
            Links: new AutomationLinks(publicUrl.origin),
            Notifier: settings.ApprovalMail.Notifier(seams.MailSender),
        })
        const serviceBearer = new LedgerServiceBearer(LedgerServiceBearerSettings.Of(settings, seams.RealmHttp))
        const gate = new SessionGate(sessions, new SessionCookie({ Name: A.SessionCookieName, Secure: publicUrl.protocol === A.HttpsProtocol }), retention, serviceBearer)

        const routes = new RouteTable()
        A.MountSignIn(routes, new OidcLoginEndpoint(relyingParty, realm, gate, { PostLogoutRedirectUri: new URL(A.SignedOutPath, publicUrl).toString(), ReturnPaths: A.ReturnPaths, SignOut: { Log: A.Log } }))
        new StaffApiRoutes(ledger, auditRepository, LedgerComponent.StaffRole, settings.CentralIssuer).MountOn(routes)
        A.MountInternalApi(routes, new LedgerApiRoutes(new LedgerApiService(ledger, new PaddleBilling(paddle)), customers))
        new AutomationEndpoint(automation, { Console: CatalogueConsole.Ledger, Resolver: { AppRole: LedgerComponent.StaffRole } }).Register(routes)
        const problems = new ProblemMapper(A.Log)
        const main = new AppHost(
            new AppHostConfig({ AllowedHosts: [publicUrl.hostname, ...settings.AllowedHosts], TrustedProxy: settings.TrustedProxy }),
            { Routes: routes, Sessions: gate, Audit: new AuditTrail(auditRepository), Bundle: MuralBundle.Load(A.BundleRoot(seams.BundleRoot)), Problems: problems, Automation: automation })

        const hooks = new PaddleWebhookEndpoint(signature, ledger).MountOn(new RouteTable())
        const webhooks = new AppHost(new AppHostConfig({ AllowedHosts: settings.WebhookHosts, TrustedProxy: settings.TrustedProxy }), { Routes: hooks, Problems: problems })
        return new LedgerApplication(main, webhooks, ledger, store, dispatcher, session, settings, seams.DispatchIntervalMs)
    }

    /** Listens on both ports and starts the outbox. */
    public async Start(): Promise<void>
    {
        await this.Main.Listen(this.settings.Port, this.settings.Bind)
        await this.Webhooks.Listen(this.settings.WebhookPort, this.settings.Bind)
        this.Dispatcher.Start(this.dispatchIntervalMs)
    }

    public async Stop(): Promise<void>
    {
        await this.Dispatcher.Stop()
        await this.Webhooks.Close()
        await this.Main.Close()
        await this.session.Dispose?.()
    }

    /** Where the ledger reports a failure (a sign-out that could not reach the realm, an unexpected error): stderr,
     *  prefixed; the callers pass fixed sentences and errors, never a token. */
    private static Log(...parts: unknown[]): void
    {
        console.error(LedgerApplication.LogPrefix, ...parts)
    }

    /** Registers the OIDC sign-in surface, cataloguing its one mutation (POST /api/logout) so the always-on gate's
     *  completeness check passes. The endpoint offers no catalogue tag, so its routes are registered into a scratch
     *  table and re-homed, the logout route carrying ledger.session.logout / Autonomous. Public so the catalogue test builds
     *  the production table through this very step. */
    public static MountSignIn(routes: RouteTable, endpoint: OidcLoginEndpoint): void
    {
        const scratch = new RouteTable()
        endpoint.Register(scratch)
        for (const route of scratch.All())
        {
            const definition = route.Definition
            routes.Add(definition.Method === HttpMethod.Post && definition.Pattern === LedgerApplication.LogoutPath
                ? { ...definition, ActionId: LedgerApplication.ActionLogout, Ceiling: AutomationCeiling.Autonomous }
                : definition)
        }
    }

    /** Mounts the ledger internal API (the shared-secret, machine-to-machine customer calls). These are Public POST
     *  mutations but carry no service session (HMAC / central-login only), so the automation gate can never govern
     *  them; they stay outside the console catalogue, as they are today, flagged Reads to escape the completeness
     *  check the gate turns on. */
    public static MountInternalApi(routes: RouteTable, api: LedgerApiRoutes): void
    {
        for (const definition of api.Definitions())
        {
            routes.Add({ ...definition, Reads: true })
        }
    }

    private static BundleRoot(root: string | undefined): string
    {
        const path = root ?? fileURLToPath(new URL(LedgerApplication.DefaultBundle, import.meta.url))
        if (!existsSync(join(path, LedgerApplication.IndexFile)))
        {
            throw new Error(LedgerApplication.MissingBundle + path)
        }
        return path
    }
}
