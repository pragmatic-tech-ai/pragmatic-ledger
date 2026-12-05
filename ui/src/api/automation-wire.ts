// The automation surface's wire shapes (C1's AutomationEndpoint: JSON members are lowercase, timestamps ISO strings)
// and the defensive readers that turn an untyped reply into them. These mirror the serialized JSON, so their members
// keep the wire's lowercase casing (the workspace rule for data-shape properties that mirror JSON).

import { WireObject } from './ledger-wire.js'

// One catalogued action with the caller's effective level: the id, the route, the reviewed ceiling, and the level the
// caller gets now (the service principal's own, or the `*` level for a human).
export interface AutomationActionDto
{
    readonly action: string
    readonly method: string
    readonly pattern: string
    readonly ceiling: string
    readonly level: string
}

// One per-action, per-principal setting (`*` or a client id); the level is always <= the action's ceiling.
export interface AutomationSettingDto
{
    readonly action: string
    readonly principal: string
    readonly level: string
}

// The runtime automation policy: the kill switch (enabled), the settings, the ticket and pending lifetimes, and who
// last changed it (absent when never saved).
export interface AutomationPolicyDto
{
    readonly schema?: number
    readonly enabled: boolean
    readonly settings: readonly AutomationSettingDto[]
    readonly ticketLifetimeMs: number
    readonly pendingLifetimeMs: number
    readonly updatedBy?: string
    readonly updatedAt?: string
}

// One approval in the queue, as the server delivers it (its preview is already redacted server-side). The resolution
// fields are present only once it is resolved.
export interface ApprovalDto
{
    readonly id: string
    readonly status: string
    readonly action: string
    readonly method: string
    readonly path: string
    readonly preview: string
    readonly submittedAt: string
    readonly expiresAt: string
    readonly resolvedBy?: string
    readonly resolvedAt?: string
    readonly reason?: string
    readonly ticketExpiresAt?: string
}

// Reads each automation reply into its wire type, defensively (a missing or mistyped member throws LedgerWireError).
export class AutomationWire
{
    private static readonly ActionsMember = 'actions'
    private static readonly ApprovalsMember = 'approvals'
    private static readonly SettingsMember = 'settings'
    private static readonly ActionMember = 'action'
    private static readonly MethodMember = 'method'
    private static readonly PatternMember = 'pattern'
    private static readonly CeilingMember = 'ceiling'
    private static readonly LevelMember = 'level'
    private static readonly PrincipalMember = 'principal'
    private static readonly EnabledMember = 'enabled'
    private static readonly TicketLifetimeMember = 'ticketLifetimeMs'
    private static readonly PendingLifetimeMember = 'pendingLifetimeMs'
    private static readonly UpdatedByMember = 'updatedBy'
    private static readonly UpdatedAtMember = 'updatedAt'
    private static readonly IdMember = 'id'
    private static readonly StatusMember = 'status'
    private static readonly PathMember = 'path'
    private static readonly PreviewMember = 'preview'
    private static readonly SubmittedAtMember = 'submittedAt'
    private static readonly ExpiresAtMember = 'expiresAt'
    private static readonly ResolvedByMember = 'resolvedBy'
    private static readonly ResolvedAtMember = 'resolvedAt'
    private static readonly ReasonMember = 'reason'
    private static readonly TicketExpiresAtMember = 'ticketExpiresAt'

    public static Actions(payload: unknown): AutomationActionDto[]
    {
        return WireObject.Of(payload).RequiredList(AutomationWire.ActionsMember, o => ({
            action: o.String(AutomationWire.ActionMember),
            method: o.String(AutomationWire.MethodMember),
            pattern: o.String(AutomationWire.PatternMember),
            ceiling: o.String(AutomationWire.CeilingMember),
            level: o.String(AutomationWire.LevelMember),
        }))
    }

    public static Policy(payload: unknown): AutomationPolicyDto
    {
        const o = WireObject.Of(payload)
        return {
            enabled: o.Boolean(AutomationWire.EnabledMember),
            settings: o.List(AutomationWire.SettingsMember, s => AutomationWire.Setting(s)),
            ticketLifetimeMs: o.Number(AutomationWire.TicketLifetimeMember),
            pendingLifetimeMs: o.Number(AutomationWire.PendingLifetimeMember),
            updatedBy: o.NullableString(AutomationWire.UpdatedByMember) ?? undefined,
            updatedAt: o.NullableString(AutomationWire.UpdatedAtMember) ?? undefined,
        }
    }

    public static Approvals(payload: unknown): ApprovalDto[]
    {
        return WireObject.Of(payload).RequiredList(AutomationWire.ApprovalsMember, o => AutomationWire.ApprovalOf(o))
    }

    public static Approval(payload: unknown): ApprovalDto
    {
        return AutomationWire.ApprovalOf(WireObject.Of(payload))
    }

    private static Setting(o: WireObject): AutomationSettingDto
    {
        return {
            action: o.String(AutomationWire.ActionMember),
            principal: o.String(AutomationWire.PrincipalMember),
            level: o.String(AutomationWire.LevelMember),
        }
    }

    private static ApprovalOf(o: WireObject): ApprovalDto
    {
        return {
            id: o.String(AutomationWire.IdMember),
            status: o.String(AutomationWire.StatusMember),
            action: o.String(AutomationWire.ActionMember),
            method: o.String(AutomationWire.MethodMember),
            path: o.String(AutomationWire.PathMember),
            preview: o.String(AutomationWire.PreviewMember),
            submittedAt: o.String(AutomationWire.SubmittedAtMember),
            expiresAt: o.String(AutomationWire.ExpiresAtMember),
            resolvedBy: o.NullableString(AutomationWire.ResolvedByMember) ?? undefined,
            resolvedAt: o.NullableString(AutomationWire.ResolvedAtMember) ?? undefined,
            reason: o.NullableString(AutomationWire.ReasonMember) ?? undefined,
            ticketExpiresAt: o.NullableString(AutomationWire.TicketExpiresAtMember) ?? undefined,
        }
    }
}
