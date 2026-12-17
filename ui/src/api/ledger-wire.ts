// The staff API's wire shapes (JSON members are PascalCase, timestamps ISO
// strings) and the defensive reader that turns an untyped reply into them.

export enum ClientKind
{
    Organisation = 'organisation',
    Person = 'person',
}

export enum EntitlementState
{
    Active = 'active',
    Suspended = 'suspended',
}

export enum SubscriptionState
{
    Pending = 'pending',
    Trialing = 'trialing',
    Active = 'active',
    PastDue = 'past-due',
    Paused = 'paused',
    Cancelled = 'cancelled',
}

export enum PaymentReferenceKind
{
    Customer = 'customer',
    Subscription = 'subscription',
    Transaction = 'transaction',
    Price = 'price',
}

export interface ClientRow
{
    readonly ClientId: string
    readonly Kind: ClientKind
    readonly Name: string
    readonly TenantCount: number
    // The client-wide tenants cap (D2), or null when none is set.
    readonly Cap: number | null
    // The client-scope entitlement state (account active/suspended), or null when the client has none yet.
    readonly EntitlementState: EntitlementState | null
    readonly CreatedAt: string
}

export interface ClientAdmin
{
    readonly Issuer: string
    readonly Subject: string
    readonly Email: string
}

// A customer admin named by email, bound to their subject when they first sign in.
export interface PendingAdmin
{
    readonly Issuer: string
    readonly Email: string
    readonly AddedAt: string
}

// What the staff UI needs from the ledger's configuration.
export interface StaffSettings
{
    readonly CentralIssuer: string
}

export interface ClientPerson
{
    readonly PersonId: string
    readonly Name: string
    readonly Email: string
    readonly Role: string
}

export interface Subscription
{
    readonly PlanId: string
    readonly State: SubscriptionState
    readonly PaddleSubscriptionId: string | null
    readonly PaddleCustomerId: string | null
    readonly PaddleTransactionId: string | null
    readonly CurrentPeriodEnd: string | null
    readonly CancelsAt: string | null
    readonly UpdatedAt: string
}

export type PlanLimits = Readonly<Record<string, number>>

// A tenant's entitlement: its plan, its own state and hold, and whether a plan was granted by staff.
export interface Entitlement
{
    readonly PlanId: string
    readonly State: EntitlementState
    readonly Limits: PlanLimits
    readonly Version: number
    readonly Hold: boolean
    readonly HoldReason: string | null
    readonly Granted: boolean
    readonly UpdatedAt: string
}

// The client-scope entitlement: the account's own state and its tenants-cap budget (no plan — a plan belongs to each
// tenant, not the client).
export interface ClientEntitlement
{
    readonly State: EntitlementState
    readonly Limits: PlanLimits
    readonly Version: number
    readonly UpdatedAt: string
}

export interface StatementDelivery
{
    readonly Version: number
    readonly State: string
    readonly CreatedAt: string
    readonly DeliveredAt: string | null
    readonly Attempts: number
    readonly LastError: string | null
}

export interface PaymentReference
{
    readonly Kind: PaymentReferenceKind
    readonly PaddleId: string
    readonly RecordedAt: string
    readonly EventType: string | null
}

// One tenant of a client: its own plan subscription, entitlement (with its hold) and statement deliveries.
export interface TenantDetail
{
    readonly TenantId: string
    readonly Name: string
    readonly CreatedAt: string
    readonly Subscription: Subscription | null
    readonly Entitlement: Entitlement | null
    readonly Statements: readonly StatementDelivery[]
}

export interface ClientDetail
{
    readonly ClientId: string
    readonly Kind: ClientKind
    readonly Name: string
    readonly CreatedAt: string
    readonly CampaignId: string | null
    readonly InvitationCode: string | null
    readonly Admins: readonly ClientAdmin[]
    readonly PendingAdmins: readonly PendingAdmin[]
    readonly People: readonly ClientPerson[]
    // The client-wide tenants cap (D2), or null when none is set.
    readonly Cap: number | null
    // The account-wide hold (D4): the kill switch that suspends every tenant.
    readonly Hold: boolean
    readonly HoldReason: string | null
    readonly ClientEntitlement: ClientEntitlement | null
    readonly ClientStatements: readonly StatementDelivery[]
    readonly Tenants: readonly TenantDetail[]
    readonly PaymentReferences: readonly PaymentReference[]
}

export interface PersonRow
{
    readonly PersonId: string
    readonly ClientId: string
    readonly ClientName: string
    readonly Name: string
    readonly Email: string
    readonly Role: string
}

export interface Plan
{
    readonly PlanId: string
    readonly Name: string
    readonly Description: string
    readonly Limits: PlanLimits
    readonly PaddlePriceId: string | null
    readonly Offered: boolean
}

export interface EntitlementRow
{
    readonly TenantId: string
    readonly ClientId: string
    readonly ClientName: string
    readonly PlanId: string
    readonly State: EntitlementState
    readonly Version: number
    readonly Delivered: boolean
}

export interface InvitationCode
{
    readonly Code: string
    readonly MaxUses: number | null
    readonly Uses: number
    readonly ExpiresAt: string | null
}

export interface Campaign
{
    readonly CampaignId: string
    readonly Name: string
    readonly CreatedAt: string
    readonly Codes: readonly InvitationCode[]
}

export interface AuditEntry
{
    readonly At: string
    readonly Actor: string
    readonly Action: string
    readonly Target: string
    readonly Status: string
    readonly Note: string | null
}

// The request bodies.
export interface NewClientRequest
{
    readonly Kind: ClientKind
    readonly Name: string
}

// Without a Subject the admin is pending: bound at their first sign-in with this email.
export interface NewAdminRequest
{
    readonly Issuer: string
    readonly Subject?: string
    readonly Email: string
}

export interface NewPersonRequest
{
    readonly Name: string
    readonly Email: string
    readonly Role: string
}

export interface NewCampaignRequest
{
    readonly CampaignId: string
    readonly Name: string
}

export interface NewInvitationCodeRequest
{
    readonly Code: string
    readonly MaxUses: number | null
    readonly ExpiresAt: string | null
}

// A reply the UI cannot read: a missing or mistyped member.
export class LedgerWireError extends Error
{
    private static readonly Prefix = 'The ledger sent an unexpected reply: '
    private static readonly ErrorName = 'LedgerWireError'

    public constructor(detail: string)
    {
        super(LedgerWireError.Prefix + detail)
        this.name = LedgerWireError.ErrorName
    }
}

// One JSON object of a reply, read member by member. A required member that
// is missing or has the wrong type throws LedgerWireError naming its path; a
// nullable member that is absent reads as null; an absent list reads empty.
export class WireObject
{
    private static readonly PathSeparator = '.'
    private static readonly NotObject = ' is not an object'
    private static readonly NotString = ' is not a string'
    private static readonly NotNumber = ' is not a number'
    private static readonly NotBoolean = ' is not a boolean'
    private static readonly NotList = ' is not a list'
    private static readonly NotOneOf = ' is not one of: '
    private static readonly ListSeparator = ', '
    private static readonly ReplyPath = 'reply'
    private static readonly IndexOpen = '['
    private static readonly IndexClose = ']'

    private constructor(private readonly value: Readonly<Record<string, unknown>>, private readonly path: string)
    {
    }

    public static Of(payload: unknown, path: string = WireObject.ReplyPath): WireObject
    {
        if (typeof payload !== 'object' || payload === null || Array.isArray(payload))
        {
            throw new LedgerWireError(path + WireObject.NotObject)
        }
        return new WireObject(payload as Record<string, unknown>, path)
    }

    public String(name: string): string
    {
        const value = this.value[name]
        if (typeof value !== 'string')
        {
            throw new LedgerWireError(this.PathOf(name) + WireObject.NotString)
        }
        return value
    }

    public NullableString(name: string): string | null
    {
        const value = this.value[name]
        return value === null || value === undefined ? null : this.String(name)
    }

    public Number(name: string): number
    {
        const value = this.value[name]
        if (typeof value !== 'number' || !Number.isFinite(value))
        {
            throw new LedgerWireError(this.PathOf(name) + WireObject.NotNumber)
        }
        return value
    }

    public NullableNumber(name: string): number | null
    {
        const value = this.value[name]
        return value === null || value === undefined ? null : this.Number(name)
    }

    public Boolean(name: string): boolean
    {
        const value = this.value[name]
        if (typeof value !== 'boolean')
        {
            throw new LedgerWireError(this.PathOf(name) + WireObject.NotBoolean)
        }
        return value
    }

    public Enum<T extends string>(name: string, values: Readonly<Record<string, T>>): T
    {
        const value = this.String(name)
        const members = Object.values(values)
        if (!members.includes(value as T))
        {
            throw new LedgerWireError(this.PathOf(name) + WireObject.NotOneOf + members.join(WireObject.ListSeparator))
        }
        return value as T
    }

    public NullableEnum<T extends string>(name: string, values: Readonly<Record<string, T>>): T | null
    {
        const value = this.value[name]
        return value === null || value === undefined ? null : this.Enum(name, values)
    }

    public Object(name: string): WireObject
    {
        return WireObject.Of(this.value[name], this.PathOf(name))
    }

    public NullableObject(name: string): WireObject | null
    {
        const value = this.value[name]
        return value === null || value === undefined ? null : this.Object(name)
    }

    // The member's objects, each read by `read`; absent reads as empty.
    public List<T>(name: string, read: (item: WireObject) => T): T[]
    {
        const value = this.value[name]
        return value === undefined || value === null ? [] : this.RequiredList(name, read)
    }

    // The member's objects, each read by `read`; a missing member is an
    // unexpected reply (a list page must never read a mismatched reply as
    // "nothing yet").
    public RequiredList<T>(name: string, read: (item: WireObject) => T): T[]
    {
        const value = this.value[name]
        if (!Array.isArray(value))
        {
            throw new LedgerWireError(this.PathOf(name) + WireObject.NotList)
        }
        const path = this.PathOf(name)
        return value.map((item, index) => read(WireObject.Of(item, path + WireObject.IndexOpen + index + WireObject.IndexClose)))
    }

    // A name -> integer map (plan limits); absent reads as empty.
    public Counts(name: string): PlanLimits
    {
        const value = this.value[name]
        if (value === undefined || value === null)
        {
            return {}
        }
        const map = WireObject.Of(value, this.PathOf(name))
        const counts: Record<string, number> = {}
        for (const key of Object.keys(map.value))
        {
            counts[key] = map.Number(key)
        }
        return counts
    }

    private PathOf(name: string): string
    {
        return this.path + WireObject.PathSeparator + name
    }
}

// Reads each staff API reply into its wire type.
export class LedgerWire
{
    private static readonly ClientsMember = 'Clients'
    private static readonly PeopleMember = 'People'
    private static readonly PlansMember = 'Plans'
    private static readonly EntitlementsMember = 'Entitlements'
    private static readonly CampaignsMember = 'Campaigns'
    private static readonly EntriesMember = 'Entries'
    private static readonly AdminsMember = 'Admins'
    private static readonly StatementsMember = 'Statements'
    private static readonly PaymentReferencesMember = 'PaymentReferences'
    private static readonly CodesMember = 'Codes'
    private static readonly ClientIdMember = 'ClientId'
    private static readonly ClientNameMember = 'ClientName'
    private static readonly KindMember = 'Kind'
    private static readonly NameMember = 'Name'
    private static readonly PlanIdMember = 'PlanId'
    private static readonly TenantIdMember = 'TenantId'
    private static readonly TenantCountMember = 'TenantCount'
    private static readonly CapMember = 'Cap'
    private static readonly TenantsMember = 'Tenants'
    private static readonly ClientEntitlementMember = 'ClientEntitlement'
    private static readonly ClientStatementsMember = 'ClientStatements'
    private static readonly EntitlementStateMember = 'EntitlementState'
    private static readonly CreatedAtMember = 'CreatedAt'
    private static readonly CampaignIdMember = 'CampaignId'
    private static readonly InvitationCodeMember = 'InvitationCode'
    private static readonly SubscriptionMember = 'Subscription'
    private static readonly EntitlementMember = 'Entitlement'
    private static readonly IssuerMember = 'Issuer'
    private static readonly SubjectMember = 'Subject'
    private static readonly EmailMember = 'Email'
    private static readonly PersonIdMember = 'PersonId'
    private static readonly RoleMember = 'Role'
    private static readonly StateMember = 'State'
    private static readonly PaddleSubscriptionIdMember = 'PaddleSubscriptionId'
    private static readonly PaddleCustomerIdMember = 'PaddleCustomerId'
    private static readonly PaddleTransactionIdMember = 'PaddleTransactionId'
    private static readonly CurrentPeriodEndMember = 'CurrentPeriodEnd'
    private static readonly CancelsAtMember = 'CancelsAt'
    private static readonly UpdatedAtMember = 'UpdatedAt'
    private static readonly LimitsMember = 'Limits'
    private static readonly VersionMember = 'Version'
    private static readonly HoldMember = 'Hold'
    private static readonly HoldReasonMember = 'HoldReason'
    private static readonly GrantedMember = 'Granted'
    private static readonly DeliveredAtMember = 'DeliveredAt'
    private static readonly AttemptsMember = 'Attempts'
    private static readonly LastErrorMember = 'LastError'
    private static readonly PaddleIdMember = 'PaddleId'
    private static readonly RecordedAtMember = 'RecordedAt'
    private static readonly EventTypeMember = 'EventType'
    private static readonly DescriptionMember = 'Description'
    private static readonly PaddlePriceIdMember = 'PaddlePriceId'
    private static readonly OfferedMember = 'Offered'
    private static readonly DeliveredMember = 'Delivered'
    private static readonly CodeMember = 'Code'
    private static readonly MaxUsesMember = 'MaxUses'
    private static readonly UsesMember = 'Uses'
    private static readonly ExpiresAtMember = 'ExpiresAt'
    private static readonly AtMember = 'At'
    private static readonly ActorMember = 'Actor'
    private static readonly ActionMember = 'Action'
    private static readonly TargetMember = 'Target'
    private static readonly StatusMember = 'Status'
    private static readonly NoteMember = 'Note'
    private static readonly PendingAdminsMember = 'PendingAdmins'
    private static readonly AddedAtMember = 'AddedAt'
    private static readonly CentralIssuerMember = 'CentralIssuer'
    private static readonly NoDescription = ''

    public static ClientRows(payload: unknown): ClientRow[]
    {
        return WireObject.Of(payload).RequiredList(LedgerWire.ClientsMember, o => LedgerWire.ClientRow(o))
    }

    public static ClientDetail(payload: unknown): ClientDetail
    {
        const o = WireObject.Of(payload)
        const entitlement = o.NullableObject(LedgerWire.ClientEntitlementMember)
        return {
            ClientId: o.String(LedgerWire.ClientIdMember),
            Kind: o.Enum(LedgerWire.KindMember, ClientKind),
            Name: o.String(LedgerWire.NameMember),
            CreatedAt: o.String(LedgerWire.CreatedAtMember),
            CampaignId: o.NullableString(LedgerWire.CampaignIdMember),
            InvitationCode: o.NullableString(LedgerWire.InvitationCodeMember),
            Admins: o.List(LedgerWire.AdminsMember, a => LedgerWire.Admin(a)),
            PendingAdmins: o.List(LedgerWire.PendingAdminsMember, p => LedgerWire.PendingAdmin(p)),
            People: o.List(LedgerWire.PeopleMember, p => LedgerWire.Person(p)),
            Cap: o.NullableNumber(LedgerWire.CapMember),
            Hold: o.Boolean(LedgerWire.HoldMember),
            HoldReason: o.NullableString(LedgerWire.HoldReasonMember),
            ClientEntitlement: entitlement === null ? null : LedgerWire.ClientEntitlement(entitlement),
            ClientStatements: o.List(LedgerWire.ClientStatementsMember, s => LedgerWire.Statement(s)),
            Tenants: o.List(LedgerWire.TenantsMember, t => LedgerWire.Tenant(t)),
            PaymentReferences: o.List(LedgerWire.PaymentReferencesMember, r => LedgerWire.PaymentReference(r)),
        }
    }

    public static PersonRows(payload: unknown): PersonRow[]
    {
        return WireObject.Of(payload).RequiredList(LedgerWire.PeopleMember, o => ({
            PersonId: o.String(LedgerWire.PersonIdMember),
            ClientId: o.String(LedgerWire.ClientIdMember),
            ClientName: o.String(LedgerWire.ClientNameMember),
            Name: o.String(LedgerWire.NameMember),
            Email: o.String(LedgerWire.EmailMember),
            Role: o.String(LedgerWire.RoleMember),
        }))
    }

    public static Plans(payload: unknown): Plan[]
    {
        return WireObject.Of(payload).RequiredList(LedgerWire.PlansMember, o => LedgerWire.PlanOf(o))
    }

    public static Plan(payload: unknown): Plan
    {
        return LedgerWire.PlanOf(WireObject.Of(payload))
    }

    public static EntitlementRows(payload: unknown): EntitlementRow[]
    {
        return WireObject.Of(payload).RequiredList(LedgerWire.EntitlementsMember, o => ({
            TenantId: o.String(LedgerWire.TenantIdMember),
            ClientId: o.String(LedgerWire.ClientIdMember),
            ClientName: o.String(LedgerWire.ClientNameMember),
            PlanId: o.String(LedgerWire.PlanIdMember),
            State: o.Enum(LedgerWire.StateMember, EntitlementState),
            Version: o.Number(LedgerWire.VersionMember),
            Delivered: o.Boolean(LedgerWire.DeliveredMember),
        }))
    }

    public static Campaigns(payload: unknown): Campaign[]
    {
        return WireObject.Of(payload).RequiredList(LedgerWire.CampaignsMember, o => LedgerWire.CampaignOf(o))
    }

    public static Campaign(payload: unknown): Campaign
    {
        return LedgerWire.CampaignOf(WireObject.Of(payload))
    }

    public static AuditEntries(payload: unknown): AuditEntry[]
    {
        return WireObject.Of(payload).RequiredList(LedgerWire.EntriesMember, o => ({
            At: o.String(LedgerWire.AtMember),
            Actor: o.String(LedgerWire.ActorMember),
            Action: o.String(LedgerWire.ActionMember),
            Target: o.String(LedgerWire.TargetMember),
            Status: o.String(LedgerWire.StatusMember),
            Note: o.NullableString(LedgerWire.NoteMember),
        }))
    }

    public static Settings(payload: unknown): StaffSettings
    {
        return { CentralIssuer: WireObject.Of(payload).String(LedgerWire.CentralIssuerMember) }
    }

    private static ClientRow(o: WireObject): ClientRow
    {
        return {
            ClientId: o.String(LedgerWire.ClientIdMember),
            Kind: o.Enum(LedgerWire.KindMember, ClientKind),
            Name: o.String(LedgerWire.NameMember),
            TenantCount: o.Number(LedgerWire.TenantCountMember),
            Cap: o.NullableNumber(LedgerWire.CapMember),
            EntitlementState: o.NullableEnum(LedgerWire.EntitlementStateMember, EntitlementState),
            CreatedAt: o.String(LedgerWire.CreatedAtMember),
        }
    }

    private static Tenant(o: WireObject): TenantDetail
    {
        const subscription = o.NullableObject(LedgerWire.SubscriptionMember)
        const entitlement = o.NullableObject(LedgerWire.EntitlementMember)
        return {
            TenantId: o.String(LedgerWire.TenantIdMember),
            Name: o.String(LedgerWire.NameMember),
            CreatedAt: o.String(LedgerWire.CreatedAtMember),
            Subscription: subscription === null ? null : LedgerWire.Subscription(subscription),
            Entitlement: entitlement === null ? null : LedgerWire.Entitlement(entitlement),
            Statements: o.List(LedgerWire.StatementsMember, s => LedgerWire.Statement(s)),
        }
    }

    private static ClientEntitlement(o: WireObject): ClientEntitlement
    {
        return {
            State: o.Enum(LedgerWire.StateMember, EntitlementState),
            Limits: o.Counts(LedgerWire.LimitsMember),
            Version: o.Number(LedgerWire.VersionMember),
            UpdatedAt: o.String(LedgerWire.UpdatedAtMember),
        }
    }

    private static Admin(o: WireObject): ClientAdmin
    {
        return {
            Issuer: o.String(LedgerWire.IssuerMember),
            Subject: o.String(LedgerWire.SubjectMember),
            Email: o.String(LedgerWire.EmailMember),
        }
    }

    private static PendingAdmin(o: WireObject): PendingAdmin
    {
        return {
            Issuer: o.String(LedgerWire.IssuerMember),
            Email: o.String(LedgerWire.EmailMember),
            AddedAt: o.String(LedgerWire.AddedAtMember),
        }
    }

    private static Person(o: WireObject): ClientPerson
    {
        return {
            PersonId: o.String(LedgerWire.PersonIdMember),
            Name: o.String(LedgerWire.NameMember),
            Email: o.String(LedgerWire.EmailMember),
            Role: o.String(LedgerWire.RoleMember),
        }
    }

    private static Subscription(o: WireObject): Subscription
    {
        return {
            PlanId: o.String(LedgerWire.PlanIdMember),
            State: o.Enum(LedgerWire.StateMember, SubscriptionState),
            PaddleSubscriptionId: o.NullableString(LedgerWire.PaddleSubscriptionIdMember),
            PaddleCustomerId: o.NullableString(LedgerWire.PaddleCustomerIdMember),
            PaddleTransactionId: o.NullableString(LedgerWire.PaddleTransactionIdMember),
            CurrentPeriodEnd: o.NullableString(LedgerWire.CurrentPeriodEndMember),
            CancelsAt: o.NullableString(LedgerWire.CancelsAtMember),
            UpdatedAt: o.String(LedgerWire.UpdatedAtMember),
        }
    }

    private static Entitlement(o: WireObject): Entitlement
    {
        return {
            PlanId: o.String(LedgerWire.PlanIdMember),
            State: o.Enum(LedgerWire.StateMember, EntitlementState),
            Limits: o.Counts(LedgerWire.LimitsMember),
            Version: o.Number(LedgerWire.VersionMember),
            Hold: o.Boolean(LedgerWire.HoldMember),
            HoldReason: o.NullableString(LedgerWire.HoldReasonMember),
            Granted: o.Boolean(LedgerWire.GrantedMember),
            UpdatedAt: o.String(LedgerWire.UpdatedAtMember),
        }
    }

    private static Statement(o: WireObject): StatementDelivery
    {
        return {
            Version: o.Number(LedgerWire.VersionMember),
            State: o.String(LedgerWire.StateMember),
            CreatedAt: o.String(LedgerWire.CreatedAtMember),
            DeliveredAt: o.NullableString(LedgerWire.DeliveredAtMember),
            Attempts: o.Number(LedgerWire.AttemptsMember),
            LastError: o.NullableString(LedgerWire.LastErrorMember),
        }
    }

    private static PaymentReference(o: WireObject): PaymentReference
    {
        return {
            Kind: o.Enum(LedgerWire.KindMember, PaymentReferenceKind),
            PaddleId: o.String(LedgerWire.PaddleIdMember),
            RecordedAt: o.String(LedgerWire.RecordedAtMember),
            EventType: o.NullableString(LedgerWire.EventTypeMember),
        }
    }

    private static PlanOf(o: WireObject): Plan
    {
        return {
            PlanId: o.String(LedgerWire.PlanIdMember),
            Name: o.String(LedgerWire.NameMember),
            Description: o.NullableString(LedgerWire.DescriptionMember) ?? LedgerWire.NoDescription,
            Limits: o.Counts(LedgerWire.LimitsMember),
            PaddlePriceId: o.NullableString(LedgerWire.PaddlePriceIdMember),
            Offered: o.Boolean(LedgerWire.OfferedMember),
        }
    }

    private static CampaignOf(o: WireObject): Campaign
    {
        return {
            CampaignId: o.String(LedgerWire.CampaignIdMember),
            Name: o.String(LedgerWire.NameMember),
            CreatedAt: o.String(LedgerWire.CreatedAtMember),
            Codes: o.List(LedgerWire.CodesMember, c => ({
                Code: c.String(LedgerWire.CodeMember),
                MaxUses: c.NullableNumber(LedgerWire.MaxUsesMember),
                Uses: c.Number(LedgerWire.UsesMember),
                ExpiresAt: c.NullableString(LedgerWire.ExpiresAtMember),
            })),
        }
    }
}
