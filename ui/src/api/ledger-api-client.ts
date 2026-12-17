import { ApiError, AppSessionClient, type AppShellConfig, type FetchFunction } from '@pragmatic-tech-ai/pragmatic-app-shell'
import {
    LedgerWire,
    type AuditEntry,
    type Campaign,
    type ClientDetail,
    type ClientRow,
    type EntitlementRow,
    type NewAdminRequest,
    type NewCampaignRequest,
    type NewClientRequest,
    type NewInvitationCodeRequest,
    type NewPersonRequest,
    type PersonRow,
    type Plan,
    type StaffSettings,
} from './ledger-wire.js'
import { AutomationWire, type ApprovalDto, type AutomationActionDto, type AutomationPolicyDto } from './automation-wire.js'

// A rejected policy save (400 invalid_policy): the server's problems, listed for the operator to fix.
export class AutomationPolicyRejected extends Error
{
    private static readonly ErrorName = 'AutomationPolicyRejected'
    private static readonly Message = 'The automation policy was rejected.'

    public constructor(public readonly Problems: readonly string[])
    {
        super(AutomationPolicyRejected.Message)
        this.name = AutomationPolicyRejected.ErrorName
    }
}

// The ledger's staff API client. Extends the shell's session client, so every
// staff request feeds the same Unauthorized / Forbidden signals the session
// service listens to (a 401 anywhere returns to sign-in). Every route needs a
// session holding the ledger's `staff` application role; every mutation is a
// POST with a JSON object body. Replies are read defensively (LedgerWire).
export class LedgerApiClient extends AppSessionClient
{
    private static readonly ClientsRoute = '/api/ledger/clients'
    private static readonly PeopleRoute = '/api/ledger/people'
    private static readonly PlansRoute = '/api/ledger/plans'
    private static readonly EntitlementsRoute = '/api/ledger/entitlements'
    private static readonly CampaignsRoute = '/api/ledger/campaigns'
    private static readonly AuditRoute = '/api/ledger/audit'
    private static readonly SettingsRoute = '/api/ledger/settings'
    private static readonly AutomationActionsRoute = '/api/automation/actions'
    private static readonly AutomationPolicyRoute = '/api/automation/policy'
    private static readonly AutomationApprovalsRoute = '/api/automation/approvals'
    private static readonly ApproveSegment = '/approve'
    private static readonly RefuseSegment = '/refuse'
    private static readonly StatusQuery = '?status='
    private static readonly PolicySchema = 1
    private static readonly ProblemsField = 'problems'
    private static readonly InvalidPolicyStatus = 400
    private static readonly ReasonField = 'reason'
    private static readonly Slash = '/'
    private static readonly AdminsSegment = '/admins'
    private static readonly RemoveSegment = '/remove'
    private static readonly PendingSegment = '/pending'
    private static readonly PeopleSegment = '/people'
    private static readonly GrantSegment = '/grant'
    private static readonly HoldSegment = '/hold'
    private static readonly ReleaseSegment = '/release'
    private static readonly TenantsSegment = '/tenants'
    private static readonly CodesSegment = '/codes'

    public constructor(config: AppShellConfig, fetcher?: FetchFunction)
    {
        super(config, fetcher)
    }

    public async ListClients(): Promise<ClientRow[]>
    {
        return LedgerWire.ClientRows(await this.Get<unknown>(LedgerApiClient.ClientsRoute))
    }

    public async GetClient(clientId: string): Promise<ClientDetail>
    {
        return LedgerWire.ClientDetail(await this.Get<unknown>(LedgerApiClient.ClientRoute(clientId)))
    }

    public async CreateClient(request: NewClientRequest): Promise<ClientDetail>
    {
        return LedgerWire.ClientDetail(await this.Post<unknown>(LedgerApiClient.ClientsRoute, request))
    }

    public async AddAdmin(clientId: string, request: NewAdminRequest): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.AdminsSegment, request)
    }

    public async RemoveAdmin(clientId: string, issuer: string, subject: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.AdminsSegment + LedgerApiClient.RemoveSegment,
            { Issuer: issuer, Subject: subject })
    }

    public async RemovePendingAdmin(clientId: string, issuer: string, email: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.AdminsSegment + LedgerApiClient.PendingSegment + LedgerApiClient.RemoveSegment,
            { Issuer: issuer, Email: email })
    }

    public async AddPerson(clientId: string, request: NewPersonRequest): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.PeopleSegment, request)
    }

    public async RemovePerson(clientId: string, personId: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.PeopleSegment
            + LedgerApiClient.Slash + encodeURIComponent(personId) + LedgerApiClient.RemoveSegment, {})
    }

    // Grants a plan to one tenant of the client (a plan not offered for purchase).
    public async GrantPlan(clientId: string, tenantId: string, planId: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.GrantSegment, { TenantId: tenantId, PlanId: planId })
    }

    // Holds the whole client account (the kill switch that suspends every tenant).
    public async Hold(clientId: string, reason: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.HoldSegment, { Reason: reason })
    }

    public async Release(clientId: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.ReleaseSegment, {})
    }

    // Holds one tenant of the client, suspending that tenant alone.
    public async HoldTenant(clientId: string, tenantId: string, reason: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.TenantRoute(clientId, tenantId) + LedgerApiClient.HoldSegment, { Reason: reason })
    }

    public async ReleaseTenant(clientId: string, tenantId: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.TenantRoute(clientId, tenantId) + LedgerApiClient.ReleaseSegment, {})
    }

    public async ListPeople(): Promise<PersonRow[]>
    {
        return LedgerWire.PersonRows(await this.Get<unknown>(LedgerApiClient.PeopleRoute))
    }

    public async ListPlans(): Promise<Plan[]>
    {
        return LedgerWire.Plans(await this.Get<unknown>(LedgerApiClient.PlansRoute))
    }

    // Creates the plan, or updates the one with the same PlanId.
    public async SavePlan(plan: Plan): Promise<Plan>
    {
        return LedgerWire.Plan(await this.Post<unknown>(LedgerApiClient.PlansRoute, plan))
    }

    public async ListEntitlements(): Promise<EntitlementRow[]>
    {
        return LedgerWire.EntitlementRows(await this.Get<unknown>(LedgerApiClient.EntitlementsRoute))
    }

    public async ListCampaigns(): Promise<Campaign[]>
    {
        return LedgerWire.Campaigns(await this.Get<unknown>(LedgerApiClient.CampaignsRoute))
    }

    public async CreateCampaign(request: NewCampaignRequest): Promise<Campaign>
    {
        return LedgerWire.Campaign(await this.Post<unknown>(LedgerApiClient.CampaignsRoute, request))
    }

    public async AddInvitationCode(campaignId: string, request: NewInvitationCodeRequest): Promise<Campaign>
    {
        const route = LedgerApiClient.CampaignsRoute + LedgerApiClient.Slash + encodeURIComponent(campaignId) + LedgerApiClient.CodesSegment
        return LedgerWire.Campaign(await this.Post<unknown>(route, request))
    }

    public async ListAudit(): Promise<AuditEntry[]>
    {
        return LedgerWire.AuditEntries(await this.Get<unknown>(LedgerApiClient.AuditRoute))
    }

    public async GetSettings(): Promise<StaffSettings>
    {
        return LedgerWire.Settings(await this.Get<unknown>(LedgerApiClient.SettingsRoute))
    }

    public async AutomationActions(): Promise<AutomationActionDto[]>
    {
        return AutomationWire.Actions(await this.Get<unknown>(LedgerApiClient.AutomationActionsRoute))
    }

    public async AutomationPolicy(): Promise<AutomationPolicyDto>
    {
        return AutomationWire.Policy(await this.Get<unknown>(LedgerApiClient.AutomationPolicyRoute))
    }

    // Saves the whole policy document. A 400 invalid_policy is rethrown as AutomationPolicyRejected carrying the
    // server's problems, so the Automation section lists them; any other failure propagates as-is.
    public async SaveAutomationPolicy(policy: AutomationPolicyDto): Promise<void>
    {
        const document = {
            schema: LedgerApiClient.PolicySchema,
            enabled: policy.enabled,
            settings: policy.settings,
            ticketLifetimeMs: policy.ticketLifetimeMs,
            pendingLifetimeMs: policy.pendingLifetimeMs,
        }
        try
        {
            await this.Put<unknown>(LedgerApiClient.AutomationPolicyRoute, document)
        }
        catch (e)
        {
            if (e instanceof ApiError && e.Status === LedgerApiClient.InvalidPolicyStatus)
            {
                throw new AutomationPolicyRejected(LedgerApiClient.ProblemsOf(e))
            }
            throw e
        }
    }

    public async Approvals(status?: string): Promise<ApprovalDto[]>
    {
        const route = status === undefined || status.length === 0 ? LedgerApiClient.AutomationApprovalsRoute : LedgerApiClient.AutomationApprovalsRoute + LedgerApiClient.StatusQuery + encodeURIComponent(status)
        return AutomationWire.Approvals(await this.Get<unknown>(route))
    }

    public async Approval(id: string): Promise<ApprovalDto>
    {
        return AutomationWire.Approval(await this.Get<unknown>(LedgerApiClient.ApprovalRoute(id)))
    }

    public async ApproveApproval(id: string): Promise<void>
    {
        await this.Post<unknown>(LedgerApiClient.ApprovalRoute(id) + LedgerApiClient.ApproveSegment, {})
    }

    public async RefuseApproval(id: string, reason: string): Promise<void>
    {
        await this.Post<unknown>(LedgerApiClient.ApprovalRoute(id) + LedgerApiClient.RefuseSegment, { [LedgerApiClient.ReasonField]: reason })
    }

    private static ProblemsOf(error: ApiError): readonly string[]
    {
        const problems = error.Body?.[LedgerApiClient.ProblemsField]
        return Array.isArray(problems) ? problems.filter((p): p is string => typeof p === 'string') : [error.message]
    }

    private static ApprovalRoute(id: string): string
    {
        return LedgerApiClient.AutomationApprovalsRoute + LedgerApiClient.Slash + encodeURIComponent(id)
    }

    private async PostDetail(route: string, body: object): Promise<ClientDetail>
    {
        return LedgerWire.ClientDetail(await this.Post<unknown>(route, body))
    }

    private static ClientRoute(clientId: string): string
    {
        return LedgerApiClient.ClientsRoute + LedgerApiClient.Slash + encodeURIComponent(clientId)
    }

    private static TenantRoute(clientId: string, tenantId: string): string
    {
        return LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.TenantsSegment + LedgerApiClient.Slash + encodeURIComponent(tenantId)
    }
}
