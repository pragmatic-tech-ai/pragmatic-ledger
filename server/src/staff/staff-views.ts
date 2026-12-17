import type { AuditEntry } from '@pragmatic-tech-ai/pragmatic-app-host'
import type { CampaignRecord, InvitationCodeRecord } from '../domain/campaign-records.js'
import type { PlanRecord } from '../domain/plan-record.js'
import type { StatementOutboxEntry } from '../domain/statement-outbox-entry.js'
import type { ClientDetail, ClientSummary, EntitlementSummary, PersonSummary, TenantDetail } from '../ledger/client-detail.js'

/** The staff API's JSON (PascalCase members, ISO timestamps, null for absent). */
export class StaffViews
{
    public static ClientRow(summary: ClientSummary): Record<string, unknown>
    {
        const c = summary.Client
        return {
            ClientId: c.ClientId,
            Kind: c.Kind,
            Name: c.Name,
            TenantCount: summary.TenantCount,
            Cap: summary.Cap?.Tenants ?? null,
            EntitlementState: summary.ClientEntitlement?.State ?? null,
            CreatedAt: c.CreatedAt.toISOString(),
        }
    }

    public static Detail(d: ClientDetail): Record<string, unknown>
    {
        const c = d.Client
        const e = d.ClientEntitlement
        return {
            ClientId: c.ClientId,
            Kind: c.Kind,
            Name: c.Name,
            CreatedAt: c.CreatedAt.toISOString(),
            CampaignId: c.CampaignId,
            InvitationCode: c.InvitationCode,
            Admins: d.Admins.map(admin => admin.Subject.ToJson()),
            PendingAdmins: d.PendingAdmins.map(p => ({ Issuer: p.Issuer, Email: p.Email, AddedAt: p.AddedAt.toISOString() })),
            People: d.People.map(p => ({ PersonId: p.PersonId, Name: p.Name, Email: p.Email, Role: p.Role })),
            Cap: d.Cap?.Tenants ?? null,
            Hold: d.ClientHold !== null,
            HoldReason: d.ClientHold?.Reason ?? null,
            ClientEntitlement: e === null ? null : {
                State: e.State,
                Limits: e.Limits.ToJson(),
                Version: e.Version,
                UpdatedAt: e.UpdatedAt.toISOString(),
            },
            ClientStatements: d.ClientStatements.map(st => StaffViews.Statement(st)),
            Tenants: d.Tenants.map(t => StaffViews.Tenant(t)),
            PaymentReferences: d.References.map(r => ({ Kind: r.Kind, PaddleId: r.PaddleId, RecordedAt: r.RecordedAt.toISOString(), EventType: r.EventType })),
        }
    }

    private static Tenant(t: TenantDetail): Record<string, unknown>
    {
        const s = t.Subscription
        const e = t.Entitlement
        return {
            TenantId: t.Tenant.TenantId,
            Name: t.Tenant.Name,
            CreatedAt: t.Tenant.CreatedAt.toISOString(),
            Subscription: s === null ? null : {
                PlanId: s.PlanId,
                State: s.State,
                PaddleSubscriptionId: s.PaddleSubscriptionId,
                PaddleCustomerId: s.PaddleCustomerId,
                PaddleTransactionId: s.PaddleTransactionId,
                CurrentPeriodEnd: StaffViews.Time(s.CurrentPeriodEnd),
                CancelsAt: StaffViews.Time(s.CancelsAt),
                UpdatedAt: s.UpdatedAt.toISOString(),
            },
            Entitlement: e === null ? null : {
                PlanId: e.PlanId,
                State: e.State,
                Limits: e.Limits.ToJson(),
                Version: e.Version,
                Hold: t.Hold !== null,
                HoldReason: t.Hold?.Reason ?? null,
                Granted: t.Grant !== null,
                UpdatedAt: e.UpdatedAt.toISOString(),
            },
            Statements: t.Statements.map(st => StaffViews.Statement(st)),
        }
    }

    private static Statement(st: StatementOutboxEntry): Record<string, unknown>
    {
        return { Version: st.Version, State: st.State, CreatedAt: st.CreatedAt.toISOString(), DeliveredAt: StaffViews.Time(st.DeliveredAt), Attempts: st.Attempts, LastError: st.LastError }
    }

    public static Person(summary: PersonSummary): Record<string, unknown>
    {
        const p = summary.Person
        return { PersonId: p.PersonId, ClientId: p.ClientId, ClientName: summary.ClientName, Name: p.Name, Email: p.Email, Role: p.Role }
    }

    public static Plan(plan: PlanRecord): Record<string, unknown>
    {
        return { PlanId: plan.PlanId, Name: plan.Name, Description: plan.Description, Limits: plan.Limits.ToJson(), PaddlePriceId: plan.PaddlePriceId, Offered: plan.Offered }
    }

    public static Entitlement(summary: EntitlementSummary): Record<string, unknown>
    {
        const e = summary.Entitlement
        return { TenantId: e.TenantId, ClientId: e.ClientId, ClientName: summary.ClientName, PlanId: e.PlanId, State: e.State, Version: e.Version, Delivered: summary.Delivered }
    }

    public static Campaign(campaign: CampaignRecord, codes: readonly InvitationCodeRecord[]): Record<string, unknown>
    {
        return {
            CampaignId: campaign.CampaignId,
            Name: campaign.Name,
            CreatedAt: campaign.CreatedAt.toISOString(),
            Codes: codes.map(code => ({ Code: code.Code, MaxUses: code.MaxUses, Uses: code.Uses, ExpiresAt: StaffViews.Time(code.ExpiresAt) })),
        }
    }

    public static Audit(entry: AuditEntry): Record<string, unknown>
    {
        return { At: entry.At.toISOString(), Actor: entry.Actor, Action: entry.Action, Target: entry.Target, Status: entry.Status, Note: entry.Note ?? null }
    }

    private static Time(value: Date | null): string | null
    {
        return value === null ? null : value.toISOString()
    }
}
