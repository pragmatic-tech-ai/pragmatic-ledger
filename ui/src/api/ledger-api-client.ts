import { AppSessionClient, type AppShellConfig, type FetchFunction } from '@pragmatic-tech-ai/pragmatic-app-shell'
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
    private static readonly Slash = '/'
    private static readonly AdminsSegment = '/admins'
    private static readonly RemoveSegment = '/remove'
    private static readonly PendingSegment = '/pending'
    private static readonly PeopleSegment = '/people'
    private static readonly GrantSegment = '/grant'
    private static readonly HoldSegment = '/hold'
    private static readonly ReleaseSegment = '/release'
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

    public async GrantPlan(clientId: string, planId: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.GrantSegment, { PlanId: planId })
    }

    public async Hold(clientId: string, reason: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.HoldSegment, { Reason: reason })
    }

    public async Release(clientId: string): Promise<ClientDetail>
    {
        return this.PostDetail(LedgerApiClient.ClientRoute(clientId) + LedgerApiClient.ReleaseSegment, {})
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

    private async PostDetail(route: string, body: object): Promise<ClientDetail>
    {
        return LedgerWire.ClientDetail(await this.Post<unknown>(route, body))
    }

    private static ClientRoute(clientId: string): string
    {
        return LedgerApiClient.ClientsRoute + LedgerApiClient.Slash + encodeURIComponent(clientId)
    }
}
