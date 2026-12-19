import { AutomationCeiling, BadRequestProblem, HttpMethod, JsonFields, RouteAuth } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { ActionProbe, ActionVariant, IAuditRepository, RequestContext, RouteDefinition, RouteTable } from '@pragmatic-tech-ai/pragmatic-app-host'
import { CentralLoginSubject, ClientKinds, EntitlementLimits } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'
import { PaddleReference } from '@pragmatic-tech-ai/pragmatic-ledger-contract'
import type { LedgerService } from '../ledger/ledger-service.js'
import { StaffErrorCode, StaffProblem } from '../ledger/staff-problem.js'
import { StaffIdRule } from './staff-id-rule.js'
import { StaffViews } from './staff-views.js'

/** The staff API's paths (under `/api/ledger/`). */
export class StaffApiPaths
{
    public static readonly Base = '/api/ledger/'
    public static readonly Clients = StaffApiPaths.Base + 'clients'
    public static readonly Client = StaffApiPaths.Clients + '/:clientId'
    public static readonly Admins = StaffApiPaths.Client + '/admins'
    public static readonly RemoveAdmin = StaffApiPaths.Admins + '/remove'
    public static readonly RemovePendingAdmin = StaffApiPaths.Admins + '/pending/remove'
    public static readonly ClientPeople = StaffApiPaths.Client + '/people'
    public static readonly RemovePerson = StaffApiPaths.ClientPeople + '/:personId/remove'
    public static readonly Grant = StaffApiPaths.Client + '/grant'
    public static readonly Hold = StaffApiPaths.Client + '/hold'
    public static readonly Release = StaffApiPaths.Client + '/release'
    public static readonly Cap = StaffApiPaths.Client + '/cap'
    public static readonly Tenant = StaffApiPaths.Client + '/tenants/:tenantId'
    public static readonly TenantHold = StaffApiPaths.Tenant + '/hold'
    public static readonly TenantRelease = StaffApiPaths.Tenant + '/release'
    public static readonly People = StaffApiPaths.Base + 'people'
    public static readonly Plans = StaffApiPaths.Base + 'plans'
    public static readonly Entitlements = StaffApiPaths.Base + 'entitlements'
    public static readonly Campaigns = StaffApiPaths.Base + 'campaigns'
    public static readonly Codes = StaffApiPaths.Campaigns + '/:campaignId/codes'
    public static readonly Audit = StaffApiPaths.Base + 'audit'
    public static readonly Settings = StaffApiPaths.Base + 'settings'
}

/**
 * The staff UI's API: every route needs a session holding the ledger's application role (`staff`), and every
 * mutation is a `POST` with a JSON object body, strictly read (unknown members refused) and audited by the host.
 */
export class StaffApiRoutes
{
    public static readonly BodyLimit = 32 * 1024
    private static readonly AuditLimit = 200
    // Automation-catalogue action ids (ledger.<area>.<verb>). Most staff mutations are Supervised (delegable, but the
    // human step — chat go-ahead or async approval — is required). ActionAdminAdd is payload-discriminated (design §5.2,
    // the staff-account line): the None fallback splits into ledger.admin.invite (no Subject — create-and-invite, the
    // invitee proves their own email at the central login, so Supervised) and ledger.admin.bind-subject (a Subject is
    // present — binding a raw subject hands a third party customer-admin power directly, so None). A malformed or
    // missing body resolves to the None fallback (fail-closed).
    private static readonly ActionClientCreate = 'ledger.client.create'
    private static readonly ActionClientHold = 'ledger.client.hold'
    private static readonly ActionClientRelease = 'ledger.client.release'
    private static readonly ActionClientSetCap = 'ledger.client.set-cap'
    private static readonly ActionTenantHold = 'ledger.tenant.hold'
    private static readonly ActionTenantRelease = 'ledger.tenant.release'
    private static readonly ActionAdminAdd = 'ledger.admin.add'
    private static readonly ActionAdminInvite = 'ledger.admin.invite'
    private static readonly ActionAdminBindSubject = 'ledger.admin.bind-subject'
    private static readonly ActionAdminRemove = 'ledger.admin.remove'
    private static readonly ActionAdminRemovePending = 'ledger.admin.remove-pending'
    private static readonly ActionPersonAdd = 'ledger.person.add'
    private static readonly ActionPersonRemove = 'ledger.person.remove'
    private static readonly ActionPlanGrant = 'ledger.plan.grant'
    private static readonly ActionPlanUpsert = 'ledger.plan.upsert'
    private static readonly ActionCampaignCreate = 'ledger.campaign.create'
    private static readonly ActionCampaignAddCode = 'ledger.campaign.add-code'
    private static readonly StatusOk = 200
    private static readonly ClientIdParam = 'clientId'
    private static readonly TenantIdParam = 'tenantId'
    private static readonly PersonIdParam = 'personId'
    private static readonly CampaignIdParam = 'campaignId'
    private static readonly MaxEmail = 254
    private static readonly PathSeparator = '.'
    private static readonly MaxIssuer = 512
    private static readonly MaxSubject = 255
    private static readonly IssuerPattern = /^https:\/\/\S+$/
    private static readonly MaxRole = 100
    private static readonly MaxReason = 500
    private static readonly MaxTenants = 100000
    private static readonly EmailPattern = /^[^\s@]+@[^\s@]+$/
    private static readonly PositiveOrNull = ': must be a positive integer or null'
    private static readonly PendingIssuerReason = ': an administrator added by email alone is bound at the central login, so the issuer must be '
    private static readonly F = {
        Kind: 'Kind', Name: 'Name', Issuer: 'Issuer', Subject: 'Subject', Email: 'Email', Role: 'Role', PlanId: 'PlanId', TenantId: 'TenantId',
        Reason: 'Reason', Tenants: 'Tenants', Description: 'Description', PaddlePriceId: 'PaddlePriceId', Offered: 'Offered', Limits: 'Limits',
        CampaignId: 'CampaignId', Code: 'Code', MaxUses: 'MaxUses', ExpiresAt: 'ExpiresAt',
        Clients: 'Clients', People: 'People', Plans: 'Plans', Entitlements: 'Entitlements', Campaigns: 'Campaigns', Entries: 'Entries',
        CentralIssuer: 'CentralIssuer',
    } as const

    /** `centralIssuer`: the central login's issuer, which the staff UI offers for a new customer admin. */
    public constructor(private readonly ledger: LedgerService, private readonly audit: IAuditRepository, private readonly staffRole: string, private readonly centralIssuer: string)
    {
    }

    public MountOn(table: RouteTable): RouteTable
    {
        for (const route of this.Definitions())
        {
            table.Add(route)
        }
        return table
    }

    public Definitions(): RouteDefinition[]
    {
        const P = StaffApiPaths
        return [
            this.Get(P.Clients, async () => ({ [StaffApiRoutes.F.Clients]: (await this.ledger.Summaries()).map(s => StaffViews.ClientRow(s)) })),
            this.Get(P.Client, async ctx => StaffViews.Detail(await this.ledger.Detail(ctx.Param(StaffApiRoutes.ClientIdParam)))),
            this.Post(P.Clients, StaffApiRoutes.ActionClientCreate, AutomationCeiling.Supervised, async (_ctx, body) =>
            {
                const fields = JsonFields.Of(body).OnlyKnown([StaffApiRoutes.F.Kind, StaffApiRoutes.F.Name])
                const client = await this.ledger.CreateClient(fields.Enum(StaffApiRoutes.F.Kind, ClientKinds.All), fields.String(StaffApiRoutes.F.Name, { Max: ClientKinds.MaxNameLength }))
                return StaffViews.Detail(await this.ledger.Detail(client.ClientId))
            }),
            this.ClientPost(P.Admins, StaffApiRoutes.ActionAdminAdd, AutomationCeiling.None, async (clientId, body) => this.AddAdmin(clientId, body), StaffApiRoutes.AdminAddVariants()),
            this.ClientPost(P.RemoveAdmin, StaffApiRoutes.ActionAdminRemove, AutomationCeiling.Supervised, async (clientId, body) =>
            {
                const fields = JsonFields.Of(body).OnlyKnown([StaffApiRoutes.F.Issuer, StaffApiRoutes.F.Subject])
                await this.ledger.RemoveAdmin(clientId, fields.String(StaffApiRoutes.F.Issuer, { Max: StaffApiRoutes.MaxIssuer }), fields.String(StaffApiRoutes.F.Subject, { Max: StaffApiRoutes.MaxSubject }))
            }),
            this.ClientPost(P.RemovePendingAdmin, StaffApiRoutes.ActionAdminRemovePending, AutomationCeiling.Supervised, async (clientId, body) =>
            {
                const fields = JsonFields.Of(body).OnlyKnown([StaffApiRoutes.F.Issuer, StaffApiRoutes.F.Email])
                await this.ledger.RemovePendingAdmin(clientId, fields.String(StaffApiRoutes.F.Issuer, { Max: StaffApiRoutes.MaxIssuer }), fields.String(StaffApiRoutes.F.Email, { Max: StaffApiRoutes.MaxEmail }))
            }),
            this.ClientPost(P.ClientPeople, StaffApiRoutes.ActionPersonAdd, AutomationCeiling.Supervised, async (clientId, body) =>
            {
                const F = StaffApiRoutes.F
                const fields = JsonFields.Of(body).OnlyKnown([F.Name, F.Email, F.Role])
                await this.ledger.AddPerson(clientId, fields.String(F.Name, { Max: ClientKinds.MaxNameLength }), fields.String(F.Email, { Max: StaffApiRoutes.MaxEmail, Pattern: StaffApiRoutes.EmailPattern }), fields.String(F.Role, { Min: 0, Max: StaffApiRoutes.MaxRole }))
            }),
            this.ClientPost(P.RemovePerson, StaffApiRoutes.ActionPersonRemove, AutomationCeiling.Supervised, async (clientId, body, ctx) =>
            {
                JsonFields.Of(body).OnlyKnown([])
                await this.ledger.RemovePerson(clientId, ctx.Param(StaffApiRoutes.PersonIdParam))
            }),
            this.ClientPost(P.Grant, StaffApiRoutes.ActionPlanGrant, AutomationCeiling.Supervised, async (_clientId, body) =>
            {
                // A grant is tenant-scoped now: the body names the tenant of the client (the route path) to grant to.
                const fields = JsonFields.Of(body).OnlyKnown([StaffApiRoutes.F.TenantId, StaffApiRoutes.F.PlanId])
                await this.ledger.GrantPlan(StaffIdRule.Id.Read(fields, StaffApiRoutes.F.TenantId), StaffIdRule.Id.Read(fields, StaffApiRoutes.F.PlanId))
            }),
            this.ClientPost(P.Cap, StaffApiRoutes.ActionClientSetCap, AutomationCeiling.Supervised, async (clientId, body) =>
            {
                // The client-scope tenant cap: how many tenants this client may have provisioned (create-tenant is gated on it).
                const fields = JsonFields.Of(body).OnlyKnown([StaffApiRoutes.F.Tenants])
                await this.ledger.SetCap(clientId, fields.Integer(StaffApiRoutes.F.Tenants, { Min: 0, Max: StaffApiRoutes.MaxTenants }))
            }),
            this.ClientPost(P.Hold, StaffApiRoutes.ActionClientHold, AutomationCeiling.Supervised, async (clientId, body) =>
            {
                const fields = JsonFields.Of(body).OnlyKnown([StaffApiRoutes.F.Reason])
                await this.ledger.Hold(clientId, fields.String(StaffApiRoutes.F.Reason, { Max: StaffApiRoutes.MaxReason }))
            }),
            this.ClientPost(P.Release, StaffApiRoutes.ActionClientRelease, AutomationCeiling.Supervised, async (clientId, body) =>
            {
                JsonFields.Of(body).OnlyKnown([])
                await this.ledger.Release(clientId)
            }),
            this.ClientPost(P.TenantHold, StaffApiRoutes.ActionTenantHold, AutomationCeiling.Supervised, async (_clientId, body, ctx) =>
            {
                // A hold on one tenant of the client (the route path), suspending that tenant alone.
                const fields = JsonFields.Of(body).OnlyKnown([StaffApiRoutes.F.Reason])
                await this.ledger.HoldTenant(ctx.Param(StaffApiRoutes.TenantIdParam), fields.String(StaffApiRoutes.F.Reason, { Max: StaffApiRoutes.MaxReason }))
            }),
            this.ClientPost(P.TenantRelease, StaffApiRoutes.ActionTenantRelease, AutomationCeiling.Supervised, async (_clientId, body, ctx) =>
            {
                JsonFields.Of(body).OnlyKnown([])
                await this.ledger.ReleaseTenant(ctx.Param(StaffApiRoutes.TenantIdParam))
            }),
            this.Get(P.People, async () => ({ [StaffApiRoutes.F.People]: (await this.ledger.People()).map(p => StaffViews.Person(p)) })),
            this.Get(P.Plans, async () => ({ [StaffApiRoutes.F.Plans]: (await this.ledger.Plans()).map(p => StaffViews.Plan(p)) })),
            this.Post(P.Plans, StaffApiRoutes.ActionPlanUpsert, AutomationCeiling.Supervised, async (_ctx, body) =>
            {
                const F = StaffApiRoutes.F
                const fields = JsonFields.Of(body).OnlyKnown([F.PlanId, F.Name, F.Description, F.Limits, F.PaddlePriceId, F.Offered])
                const plan = await this.ledger.UpsertPlan({
                    PlanId: StaffIdRule.Id.Read(fields, F.PlanId),
                    Name: fields.String(F.Name, { Max: ClientKinds.MaxNameLength }),
                    Description: fields.String(F.Description, { Min: 0, Max: 2000 }),
                    Limits: EntitlementLimits.Read(fields),
                    PaddlePriceId: fields.NullableString(F.PaddlePriceId, { Pattern: PaddleReference.IdPattern }),
                    Offered: fields.Boolean(F.Offered),
                })
                return StaffViews.Plan(plan)
            }),
            this.Get(P.Entitlements, async () => ({ [StaffApiRoutes.F.Entitlements]: (await this.ledger.Entitlements()).map(e => StaffViews.Entitlement(e)) })),
            this.Get(P.Campaigns, async () => ({ [StaffApiRoutes.F.Campaigns]: (await this.ledger.Campaigns()).map(([c, codes]) => StaffViews.Campaign(c, codes)) })),
            this.Post(P.Campaigns, StaffApiRoutes.ActionCampaignCreate, AutomationCeiling.Supervised, async (_ctx, body) =>
            {
                const F = StaffApiRoutes.F
                const fields = JsonFields.Of(body).OnlyKnown([F.CampaignId, F.Name])
                const campaignId = StaffIdRule.Id.Read(fields, F.CampaignId)
                await this.ledger.CreateCampaign(campaignId, fields.String(F.Name, { Max: ClientKinds.MaxNameLength }))
                return this.CampaignView(campaignId)
            }),
            this.Post(P.Codes, StaffApiRoutes.ActionCampaignAddCode, AutomationCeiling.Supervised, async (ctx, body) =>
            {
                const F = StaffApiRoutes.F
                const campaignId = ctx.Param(StaffApiRoutes.CampaignIdParam)
                const fields = JsonFields.Of(body).OnlyKnown([F.Code, F.MaxUses, F.ExpiresAt])
                await this.ledger.AddCode(campaignId, {
                    Code: StaffIdRule.InvitationCode.Read(fields, F.Code),
                    MaxUses: fields.NullableRead(F.MaxUses, (value, path) => StaffApiRoutes.PositiveOrNullValue(value, path)),
                    ExpiresAt: fields.NullableTimestamp(F.ExpiresAt),
                })
                return this.CampaignView(campaignId)
            }, undefined, [StaffApiRoutes.F.Code]),
            this.Get(P.Audit, async () => ({ [StaffApiRoutes.F.Entries]: (await this.audit.Recent(StaffApiRoutes.AuditLimit)).map(e => StaffViews.Audit(e)) })),
            this.Get(P.Settings, async () => ({ [StaffApiRoutes.F.CentralIssuer]: this.centralIssuer })),
        ]
    }

    /** A customer admin: with a Subject, the central-login subject itself; without one (absent, null or blank), the
     *  email waits as a pending admin, bound to its subject at that account's first verified sign-in, which only the
     *  central login's issuer can carry (the ledger internal API verifies central-login tokens only). */
    private async AddAdmin(clientId: string, body: unknown): Promise<void>
    {
        const F = StaffApiRoutes.F
        const fields = JsonFields.Of(body).OnlyKnown([F.Issuer, F.Subject, F.Email])
        const subject = fields.NullableString(F.Subject, { Min: 0, Max: StaffApiRoutes.MaxSubject })
        if (subject !== null && subject.trim().length > 0)
        {
            await this.ledger.AddAdmin(clientId, CentralLoginSubject.Parse(body))
            return
        }
        const issuer = fields.String(F.Issuer, { Max: StaffApiRoutes.MaxIssuer, Pattern: StaffApiRoutes.IssuerPattern })
        if (issuer !== this.centralIssuer)
        {
            throw new BadRequestProblem(fields.Path + StaffApiRoutes.PathSeparator + F.Issuer + StaffApiRoutes.PendingIssuerReason + this.centralIssuer)
        }
        await this.ledger.AddPendingAdmin(clientId, issuer, fields.String(F.Email, { Max: StaffApiRoutes.MaxEmail, Pattern: StaffApiRoutes.EmailPattern }))
    }

    private async CampaignView(campaignId: string): Promise<Record<string, unknown>>
    {
        const campaign = await this.ledger.Campaign(campaignId)
        if (campaign === null)
        {
            throw new StaffProblem(StaffErrorCode.UnknownCampaign)
        }
        return StaffViews.Campaign(campaign, await this.ledger.CodesOf(campaignId))
    }

    private Get(pattern: string, answer: (ctx: RequestContext) => Promise<unknown>): RouteDefinition
    {
        return {
            Method: HttpMethod.Get,
            Pattern: pattern,
            Auth: RouteAuth.Session,
            AppRole: this.staffRole,
            Handler: async ctx => ctx.WriteJson(StaffApiRoutes.StatusOk, await answer(ctx)),
        }
    }

    private Post(pattern: string, actionId: string, ceiling: AutomationCeiling, answer: (ctx: RequestContext, body: unknown) => Promise<unknown>, variants?: readonly ActionVariant[], sensitive?: readonly string[]): RouteDefinition
    {
        return {
            Method: HttpMethod.Post,
            Pattern: pattern,
            Auth: RouteAuth.Session,
            AppRole: this.staffRole,
            ActionId: actionId,
            Ceiling: ceiling,
            ...(variants === undefined ? {} : { Variants: variants }),
            ...(sensitive === undefined ? {} : { Sensitive: sensitive }),
            BodyLimit: StaffApiRoutes.BodyLimit,
            Handler: async ctx => ctx.WriteJson(StaffApiRoutes.StatusOk, await answer(ctx, (await ctx.ReadJson()) ?? {})),
        }
    }

    /** A change to one client, answered with the client's detail. */
    private ClientPost(pattern: string, actionId: string, ceiling: AutomationCeiling, change: (clientId: string, body: unknown, ctx: RequestContext) => Promise<void>, variants?: readonly ActionVariant[]): RouteDefinition
    {
        return this.Post(pattern, actionId, ceiling, async (ctx, body) =>
        {
            const clientId = ctx.Param(StaffApiRoutes.ClientIdParam)
            await change(clientId, body, ctx)
            return StaffViews.Detail(await this.ledger.Detail(clientId))
        }, variants)
    }

    /** The discriminated actions on POST .../admins (design §5.2): a non-blank Subject binds a raw central-login
     *  subject (None); its absence is create-and-invite (Supervised). Order matters — bind-subject is tried first, so a
     *  body with a Subject never resolves to the delegable invite. A missing or non-object body resolves to neither,
     *  falling back to the route's own None. */
    private static AdminAddVariants(): readonly ActionVariant[]
    {
        return [
            { ActionId: StaffApiRoutes.ActionAdminBindSubject, Ceiling: AutomationCeiling.None, Applies: probe => StaffApiRoutes.HasSubject(probe) },
            { ActionId: StaffApiRoutes.ActionAdminInvite, Ceiling: AutomationCeiling.Supervised, Applies: probe => probe.Body !== undefined && !StaffApiRoutes.HasSubject(probe) },
        ]
    }

    /** True when the body carries a non-blank string Subject — the same discriminator AddAdmin reads to choose the
     *  bind path over the pending-invite path. */
    private static HasSubject(probe: ActionProbe): boolean
    {
        const subject = probe.Body?.[StaffApiRoutes.F.Subject]
        return typeof subject === 'string' && subject.trim().length > 0
    }

    private static PositiveOrNullValue(value: unknown, path: string): number | null
    {
        if (value === null)
        {
            return null
        }
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
        {
            throw new BadRequestProblem(path + StaffApiRoutes.PositiveOrNull)
        }
        return value
    }
}
