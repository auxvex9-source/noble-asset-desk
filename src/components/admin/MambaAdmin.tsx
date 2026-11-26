import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Download, X } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/countries";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type UserMap = Record<string, { name: string; email: string }>;

type Sub = {
  id: string;
  user_id: string;
  package_id: string | null;
  package_name_snapshot: string;
  status: string;
  term: string;
  price_usd_snapshot: number;
  charged_amount: number;
  daily_trade_allowance: number;
  starts_at: string;
  expires_at: string;
};

type Pkg = {
  id: string;
  name: string;
  rank: number;
  price_usd: number;
  daily_trade_allowance: number;
  is_active: boolean;
};

const TABS = [
  "Overview",
  "Subscribers",
  "Annual requests",
  "Trades",
  "Packages",
  "Controls",
  "Audit log",
] as const;

export function MambaAdminDialog({
  users,
  onClose,
}: {
  users: UserMap;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [annualPrices, setAnnualPrices] = useState<Record<string, string>>({});
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 10;

  const { data, isPending } = useQuery({
    queryKey: ["mamba-admin"],
    queryFn: async () => {
      const [subs, annual, trades, pkgs, settings, audit] = await Promise.all([
        db.from("mamba_subscriptions").select("*").order("created_at", { ascending: false }).limit(500),
        db.from("mamba_annual_requests").select("*").order("created_at", { ascending: false }).limit(200),
        db.from("mamba_trade_records").select("*").order("created_at", { ascending: false }).limit(300),
        db.from("mamba_packages").select("*").order("rank"),
        db.from("mamba_robot_settings").select("*").eq("id", 1).maybeSingle(),
        db.from("mamba_admin_audit").select("*").order("created_at", { ascending: false }).limit(150),
      ]);
      return {
        subs: (subs.data ?? []) as Sub[],
        annual: annual.data ?? [],
        trades: trades.data ?? [],
        packages: (pkgs.data ?? []) as Pkg[],
        settings: settings.data ?? null,
        audit: audit.data ?? [],
      };
    },
  });

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["mamba-admin"] });
  }

  function requireReason(): boolean {
    if (reason.trim().length < 3) {
      toast.error("Enter a reason first. Every admin action is recorded in the audit log.");
      return false;
    }
    return true;
  }

  async function updateSubscription(subId: string, action: string, allowance?: number) {
    if (!requireReason()) return;
    setBusy(true);
    try {
      const { error } = await db.rpc("mamba_admin_update_subscription", {
        p_subscription_id: subId,
        p_action: action,
        p_daily_trade_allowance: allowance ?? null,
        p_reason: reason.trim(),
      });
      if (error) throw new Error(error.message);
      toast.success("Done. The action was written to the audit log.");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  async function decideAnnual(id: string, approve: boolean) {
    if (!requireReason()) return;
    const price = Number(annualPrices[id]);
    if (approve && (!price || price <= 0)) {
      toast.error("Set the annual price in USD before approving.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await db.rpc("mamba_admin_decide_annual_request", {
        p_request_id: id,
        p_action: approve ? "APPROVE" : "DECLINE",
        p_annual_price_usd: approve ? price : null,
        p_reason: reason.trim(),
      });
      if (error) throw new Error(error.message);
      toast.success(approve ? "Annual plan approved at the price you set." : "Annual request declined.");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Decision failed.");
    } finally {
      setBusy(false);
    }
  }

  async function updateSettings(next: { subscriptions?: boolean; paused?: boolean }) {
    if (!requireReason()) return;
    const s = data?.settings;
    setBusy(true);
    try {
      const { error } = await db.rpc("mamba_admin_update_settings", {
        p_subscriptions_enabled: next.subscriptions ?? Boolean(s?.subscriptions_enabled),
        p_globally_paused: next.paused ?? Boolean(s?.globally_paused),
        p_reason: reason.trim(),
      });
      if (error) throw new Error(error.message);
      toast.success("Mamba controls updated and written to the audit log.");
      setConfirmKey(null);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  const filteredSubs = useMemo(() => {
    let list = data?.subs ?? [];
    if (statusFilter !== "all") list = list.filter((s) => s.status === statusFilter);
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((s) => {
        const u = users[s.user_id];
        return (
          s.package_name_snapshot.toLowerCase().includes(q) ||
          (u?.name ?? "").toLowerCase().includes(q) ||
          (u?.email ?? "").toLowerCase().includes(q)
        );
      });
    }
    return list;
  }, [data, search, statusFilter, users]);

  const pageSubs = filteredSubs.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const stats = useMemo(() => {
    const subs = data?.subs ?? [];
    const now = Date.now();
    const active = subs.filter(
      (s) => s.status === "ACTIVE" && new Date(s.expires_at).getTime() > now,
    );
    const revenue = subs.reduce((sum, s) => sum + Number(s.charged_amount), 0);
    const today = new Date().toISOString().slice(0, 10);
    const tradesToday = (data?.trades ?? []).filter(
      (t: { created_at: string }) => t.created_at.slice(0, 10) === today,
    ).length;
    const pendingAnnual = (data?.annual ?? []).filter(
      (r: { status: string }) => r.status === "PENDING",
    ).length;
    return { active: active.length, revenue, tradesToday, pendingAnnual };
  }, [data]);

  function exportTrades() {
    const rows = [
      ["reference", "user", "asset", "direction", "status", "result", "opened_at"],
      ...(data?.trades ?? []).map((t: Record<string, unknown>) => [
        t.provider_trade_id ?? t.id,
        users[String(t.user_id)]?.email ?? t.user_id,
        t.asset_symbol,
        t.direction,
        t.status,
        t.result_amount,
        t.opened_at,
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? "")}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "mamba-trades.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const settings = data?.settings;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3 sm:p-4" role="dialog" aria-modal="true">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-border p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold sm:text-xl">
            <Bot className="size-5" /> Mamba Robot control centre
          </h2>
          <button onClick={onClose} aria-label="Close" className="text-muted-foreground">
            <X className="size-5" />
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto border-b border-border px-4 py-2">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={
                "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium " +
                (tab === t ? "bg-gold-gradient text-primary-foreground" : "border border-border")
              }
            >
              {t}
              {t === "Annual requests" && stats.pendingAnnual > 0 ? ` (${stats.pendingAnnual})` : ""}
            </button>
          ))}
        </div>

        <div className="border-b border-border px-4 py-2">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for admin actions (required, saved to the audit log)"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </div>

        <div className="overflow-y-auto p-4 sm:p-5">
          {isPending && <p className="text-sm text-muted-foreground">Loading Mamba Robot data…</p>}

          {!isPending && tab === "Overview" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  ["Active subscribers", String(stats.active)],
                  ["Subscription revenue", formatMoney(stats.revenue)],
                  ["Trades today", String(stats.tradesToday)],
                  ["Pending annual requests", String(stats.pendingAnnual)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-border bg-background p-3">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</p>
                    <p className="mt-1 font-display text-xl font-bold">{value}</p>
                  </div>
                ))}
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Execution status:{" "}
                <span className="font-medium text-foreground">
                  {settings?.execution_enabled && settings?.execution_provider_name
                    ? `Configured (${settings.execution_provider_name}).`
                    : "Live execution is not configured. Purchases and trades stay closed until a verified execution service is configured and enabled."}
                </span>{" "}
                New subscriptions are {settings?.subscriptions_enabled ? "enabled" : "disabled"},
                global pause is {settings?.globally_paused ? "on" : "off"}.
              </p>
            </div>
          )}

          {!isPending && tab === "Subscribers" && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <input
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(0); }}
                  placeholder="Search name, email or package"
                  className="min-w-52 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
                <select
                  value={statusFilter}
                  onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }}
                  className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
                >
                  <option value="all">All statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="EXPIRED">Expired</option>
                </select>
              </div>
              {pageSubs.map((s) => (
                <div key={s.id} className="rounded-xl border border-border bg-background p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">
                      {users[s.user_id]?.name ?? "Unknown user"}
                      <span className="ml-2 font-normal text-muted-foreground">
                        {users[s.user_id]?.email ?? s.user_id}
                      </span>
                    </p>
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium">
                      {s.status}
                      {new Date(s.expires_at).getTime() <= Date.now() && s.status === "ACTIVE" ? " · Expired" : ""}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {s.package_name_snapshot} · {s.term} · charged {formatMoney(Number(s.charged_amount))} ·
                    allowance {s.daily_trade_allowance}/day · expires{" "}
                    {new Date(s.expires_at).toLocaleDateString()}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {s.status === "ACTIVE" && (
                      <Button size="sm" variant="goldOutline" disabled={busy} onClick={() => updateSubscription(s.id, "SUSPEND")}>
                        Suspend
                      </Button>
                    )}
                    {s.status === "SUSPENDED" && (
                      <Button size="sm" variant="goldOutline" disabled={busy} onClick={() => updateSubscription(s.id, "RESUME")}>
                        Resume
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="goldOutline"
                      disabled={busy}
                      onClick={() => {
                        const v = window.prompt("New daily trade allowance (1 to 100):");
                        if (v === null) return;
                        updateSubscription(s.id, "SET_ALLOWANCE", Number(v));
                      }}
                    >
                      Set allowance
                    </Button>
                  </div>
                </div>
              ))}
              {pageSubs.length === 0 && (
                <p className="text-sm text-muted-foreground">No subscriptions match.</p>
              )}
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Page {page + 1} of {Math.max(1, Math.ceil(filteredSubs.length / PAGE_SIZE))}
                </span>
                <span className="flex gap-2">
                  <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={(page + 1) * PAGE_SIZE >= filteredSubs.length}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </Button>
                </span>
              </div>
            </div>
          )}

          {!isPending && tab === "Annual requests" && (
            <div className="space-y-3">
              {(data?.annual ?? []).map((r: Record<string, unknown>) => {
                const pkg = (data?.packages ?? []).find((p) => p.id === r.package_id);
                return (
                  <div key={String(r.id)} className="rounded-xl border border-border bg-background p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold">
                        {pkg?.name ?? "Annual plan"}
                        <span className="ml-2 font-normal text-muted-foreground">
                          {users[String(r.user_id)]?.email ?? String(r.user_id)}
                        </span>
                      </p>
                      <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium">
                        {String(r.status).replaceAll("_", " ")}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Requested {new Date(String(r.created_at)).toLocaleString()}
                      {r.annual_price_usd ? ` · approved price ${formatMoney(Number(r.annual_price_usd))}` : ""}
                    </p>
                    {r.status === "PENDING" && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          value={annualPrices[String(r.id)] ?? ""}
                          onChange={(e) =>
                            setAnnualPrices((prev) => ({ ...prev, [String(r.id)]: e.target.value }))
                          }
                          placeholder="Annual price (USD)"
                          inputMode="decimal"
                          className="w-40 rounded-lg border border-border bg-card px-3 py-2 text-sm"
                        />
                        <Button size="sm" variant="gold" disabled={busy} onClick={() => decideAnnual(String(r.id), true)}>
                          Approve at this price
                        </Button>
                        <Button size="sm" variant="goldOutline" disabled={busy} onClick={() => decideAnnual(String(r.id), false)}>
                          Decline
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
              {(data?.annual ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">No annual requests yet.</p>
              )}
            </div>
          )}

          {!isPending && tab === "Trades" && (
            <div className="space-y-3">
              <Button size="sm" variant="goldOutline" onClick={exportTrades}>
                <Download className="mr-2 size-4" /> Export CSV
              </Button>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="py-2 pr-3">Reference</th>
                      <th className="py-2 pr-3">User</th>
                      <th className="py-2 pr-3">Asset</th>
                      <th className="py-2 pr-3">Result</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.trades ?? []).map((t: Record<string, unknown>) => (
                      <tr key={String(t.id)} className="border-b border-border last:border-0">
                        <td className="py-2 pr-3 font-medium">{String(t.provider_trade_id ?? String(t.id).slice(0, 8))}</td>
                        <td className="py-2 pr-3">{users[String(t.user_id)]?.email ?? String(t.user_id)}</td>
                        <td className="py-2 pr-3">{String(t.asset_symbol)} {String(t.direction)}</td>
                        <td className="py-2 pr-3">
                          {t.result_amount === null || t.result_amount === undefined
                            ? "—"
                            : formatMoney(Number(t.result_amount))}
                        </td>
                        <td className="py-2 pr-3">{String(t.status)}</td>
                        <td className="py-2">{new Date(String(t.created_at)).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {(data?.trades ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">No Mamba trades recorded.</p>
              )}
            </div>
          )}

          {!isPending && tab === "Packages" && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                The live package catalogue. Prices and allowances were set when the catalogue was
                published and apply to new purchases.
              </p>
              {(data?.packages ?? []).map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3">
                  <p className="min-w-44 flex-1 text-sm font-semibold">
                    {p.rank}. {p.name}
                  </p>
                  <span className="text-sm">{formatMoney(Number(p.price_usd))} / 30 days</span>
                  <span className="text-xs text-muted-foreground">{p.daily_trade_allowance} trades/day</span>
                  <span className="rounded-full border border-border px-2 py-0.5 text-xs">
                    {p.is_active ? "Active" : "Inactive"}
                  </span>
                </div>
              ))}
            </div>
          )}

          {!isPending && tab === "Controls" && (
            <div className="space-y-3">
              {(
                [
                  {
                    key: "subscriptions",
                    label: "New subscriptions",
                    value: Boolean(settings?.subscriptions_enabled),
                    apply: (v: boolean) => updateSettings({ subscriptions: v }),
                  },
                  {
                    key: "paused",
                    label: "Pause all Mamba trading",
                    value: Boolean(settings?.globally_paused),
                    apply: (v: boolean) => updateSettings({ paused: v }),
                  },
                ] as const
              ).map((row) => (
                <div key={row.key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-3">
                  <div>
                    <p className="text-sm font-semibold">{row.label}</p>
                    <p className="text-xs text-muted-foreground">Currently {row.value ? "ON" : "OFF"}</p>
                  </div>
                  {confirmKey === row.key ? (
                    <span className="flex gap-2">
                      <Button size="sm" variant="gold" disabled={busy} onClick={() => row.apply(!row.value)}>
                        Confirm {row.value ? "turn off" : "turn on"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmKey(null)}>
                        Cancel
                      </Button>
                    </span>
                  ) : (
                    <Button size="sm" variant="goldOutline" onClick={() => setConfirmKey(row.key)}>
                      {row.value ? "Turn off" : "Turn on"}
                    </Button>
                  )}
                </div>
              ))}
              <p className="text-xs leading-relaxed text-muted-foreground">
                New subscriptions can only be enabled after a verified live execution service is
                configured. Every control change needs a reason and is written to the audit log.
                These controls never change market prices or completed trade results.
              </p>
            </div>
          )}

          {!isPending && tab === "Audit log" && (
            <div className="space-y-2">
              {(data?.audit ?? []).map((a: Record<string, unknown>) => (
                <div key={String(a.id)} className="rounded-lg border border-border bg-background px-3 py-2 text-xs">
                  <span className="font-semibold">{String(a.action)}</span>
                  <span className="text-muted-foreground">
                    {" "}· {new Date(String(a.created_at)).toLocaleString()}
                    {a.target_user_id ? ` · target ${users[String(a.target_user_id)]?.email ?? String(a.target_user_id)}` : ""}
                    {a.reason ? ` · reason: ${String(a.reason)}` : ""}
                  </span>
                  <span className="block truncate text-muted-foreground">
                    {JSON.stringify(a.details ?? {})}
                  </span>
                </div>
              ))}
              {(data?.audit ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">No audit entries yet.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
