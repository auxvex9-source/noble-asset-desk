import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  CheckCircle2,
  Clock3,
  MoonStar,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/countries";

// The Mamba tables/functions are managed in Lovable Cloud and are not part of
// the generated Supabase types, so this module uses a loose client view.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type MambaPackage = {
  id: string;
  slug: string;
  name: string;
  rank: number;
  price_usd: number;
  daily_trade_allowance: number;
  max_daily_trading_usd: number;
  supported_assets: string[] | null;
  strategy_level: string | null;
  risk_features: string[] | null;
  feature_summary: string[] | null;
  priority_execution: boolean;
  is_active: boolean;
};

type MambaSettings = {
  subscriptions_enabled: boolean;
  execution_enabled: boolean;
  globally_paused: boolean;
  execution_provider_name: string | null;
} | null;

type Subscription = {
  id: string;
  package_id: string | null;
  package_name_snapshot: string;
  status: string;
  term: string;
  starts_at: string;
  expires_at: string;
  price_usd_snapshot: number;
  daily_trade_allowance: number;
  charged_amount: number;
  wallet_currency: string;
};

type AnnualRequest = {
  id: string;
  package_id: string | null;
  status: string;
  annual_price_usd: number | null;
  created_at: string;
};

type TradeRecord = {
  id: string;
  asset_symbol: string;
  asset_category: string | null;
  direction: string;
  status: string;
  result_amount: number | null;
  provider_trade_id: string | null;
  opened_at: string | null;
  created_at: string;
};

const PAIRS = [
  "EUR/USD",
  "GBP/USD",
  "USD/JPY",
  "USD/CHF",
  "AUD/USD",
  "USD/CAD",
  "NZD/USD",
  "EUR/GBP",
];

function useMambaState() {
  return useQuery({
    queryKey: ["mamba-state"],
    refetchInterval: 20000,
    queryFn: async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const [pkgs, settings, subs, annual, trades, balance] = await Promise.all([
        db.from("mamba_packages").select("*").eq("is_active", true).order("rank"),
        db.from("mamba_robot_settings").select("*").eq("id", 1).maybeSingle(),
        db
          .from("mamba_subscriptions")
          .select("*")
          .eq("user_id", user?.id ?? "")
          .order("created_at", { ascending: false }),
        db
          .from("mamba_annual_requests")
          .select("*")
          .eq("user_id", user?.id ?? "")
          .order("created_at", { ascending: false }),
        db
          .from("mamba_trade_records")
          .select("*")
          .eq("user_id", user?.id ?? "")
          .order("created_at", { ascending: false })
          .limit(100),
        db.from("account_balances").select("balance, mamba_balance").eq("user_id", user?.id ?? "").maybeSingle(),
      ]);
      return {
        packages: (pkgs.data ?? []) as MambaPackage[],
        settings: (settings.data ?? null) as MambaSettings,
        subscriptions: (subs.data ?? []) as Subscription[],
        annual: (annual.data ?? []) as AnnualRequest[],
        trades: (trades.data ?? []) as TradeRecord[],
        balance: Number(balance.data?.balance ?? 0),
        mambaBalance: Number(balance.data?.mamba_balance ?? 0),
      };
    },
  });
}

const SUBSCRIPTION_PLANS = [
  { months: 1, label: "Monthly", days: 30 },
  { months: 3, label: "Quarterly", days: 90 },
  { months: 6, label: "Half year", days: 180 },
  { months: 12, label: "Annual", days: 365 },
] as const;

function planPrice(monthlyPrice: number, months: number) {
  const raw = monthlyPrice * months;
  return months > 1 ? Math.round(raw * 0.9 * 100) / 100 : raw;
}

function secondsToMidnightUtc() {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(0, Math.floor((next - now.getTime()) / 1000));
}

export function MambaRobot({ onFundAccount }: { onFundAccount: () => void }) {
  const queryClient = useQueryClient();
  const { data, isPending } = useMambaState();

  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((v) => v + 1), 30000);
    return () => clearInterval(t);
  }, []);
  const countdown = useMemo(() => {
    void tick;
    const s = secondsToMidnightUtc();
    return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  }, [tick]);

  const [asset, setAsset] = useState(PAIRS[0]);
  const [direction, setDirection] = useState<"BUY" | "SELL">("BUY");
  const [amount, setAmount] = useState("100");
  const [runMinutes, setRunMinutes] = useState("60");
  const [search, setSearch] = useState("");
  const [band, setBand] = useState("all");
  const [sort, setSort] = useState("asc");
  const [compare, setCompare] = useState<string[]>([]);
  const [confirmPkg, setConfirmPkg] = useState<MambaPackage | null>(null);
  const [subscribePkg, setSubscribePkg] = useState<MambaPackage | null>(null);
  const [planMonths, setPlanMonths] = useState(1);
  const [payAnnual, setPayAnnual] = useState<AnnualRequest | null>(null);
  const [insufficient, setInsufficient] = useState<{ price: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const settings = data?.settings ?? null;
  const executionReady = Boolean(
    settings?.execution_enabled && settings?.execution_provider_name,
  );
  const subscriptionsOpen = Boolean(
    settings?.subscriptions_enabled && executionReady && !settings?.globally_paused,
  );
  const paused = Boolean(settings?.globally_paused);

  const activeSub = useMemo(() => {
    const now = Date.now();
    return (data?.subscriptions ?? []).find(
      (s) => s.status === "ACTIVE" && new Date(s.expires_at).getTime() > now,
    );
  }, [data]);

  const usedToday = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return (data?.trades ?? []).filter((t) => t.created_at.slice(0, 10) === today).length;
  }, [data]);

  const allowance = activeSub?.daily_trade_allowance ?? 0;
  const remaining = Math.max(0, allowance - usedToday);
  const balance = data?.balance ?? 0;
  const mambaBalance = data?.mambaBalance ?? 0;

  const filteredPackages = useMemo(() => {
    let list = data?.packages ?? [];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(q));
    }
    if (band === "under5") list = list.filter((p) => Number(p.price_usd) < 5000);
    if (band === "mid")
      list = list.filter((p) => Number(p.price_usd) >= 5000 && Number(p.price_usd) <= 20000);
    if (band === "high") list = list.filter((p) => Number(p.price_usd) > 20000);
    list = [...list].sort((a, b) =>
      sort === "trades"
        ? b.daily_trade_allowance - a.daily_trade_allowance
        : sort === "desc"
          ? Number(b.price_usd) - Number(a.price_usd)
          : Number(a.price_usd) - Number(b.price_usd),
    );
    return list;
  }, [data, search, band, sort]);

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["mamba-state"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  }

  async function purchase(pkg: MambaPackage, annualRequestId?: string) {
    setBusy(true);
    try {
      const { data: quote, error: quoteError } = await db.rpc("mamba_create_quote", {
        p_package_id: pkg.id,
        p_annual_request_id: annualRequestId ?? null,
      });
      if (quoteError) throw new Error(quoteError.message);
      const { error } = await db.rpc("mamba_purchase_subscription", {
        p_quote_id: quote.quote_id,
      });
      if (error) throw new Error(error.message);
      toast.success(
        `${pkg.name} is active. Your subscription runs for ${annualRequestId ? "365" : "30"} days.`,
      );
      setConfirmPkg(null);
      setPayAnnual(null);
      refresh();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Purchase failed.";
      if (message.includes("Insufficient wallet balance")) {
        setInsufficient({ price: Number(pkg.price_usd) });
        setConfirmPkg(null);
      } else if (message.includes("live execution is configured")) {
        toast.error("Subscriptions open once live execution is configured and enabled.");
        setConfirmPkg(null);
        setPayAnnual(null);
      } else {
        toast.error(message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function subscribe(pkg: MambaPackage, months: number) {
    setBusy(true);
    try {
      const { error } = await db.rpc("mamba_subscribe", {
        p_package_id: pkg.id,
        p_months: months,
      });
      if (error) throw new Error(error.message);
      const plan = SUBSCRIPTION_PLANS.find((p) => p.months === months);
      toast.success(
        `${pkg.name} subscription is active for ${plan?.days ?? months * 30} days. The price was deducted from your Mamba balance.`,
      );
      setSubscribePkg(null);
      refresh();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Subscription failed.";
      if (message.includes("Insufficient Mamba balance")) {
        toast.error("Your Mamba balance does not cover this plan yet. Fund your Mamba balance first.");
      } else {
        toast.error(message);
      }
    } finally {
      setBusy(false);
    }
  }

  function placeTrade() {
    if (paused) {
      toast.error("Mamba trading is currently paused by the company.");
      return;
    }
    if (!activeSub) {
      toast.error("You need an active Mamba subscription before the robot can trade.");
      return;
    }
    if (remaining <= 0) {
      toast.error("You have reached today's trade allowance. It resets at midnight UTC.");
      return;
    }
    toast.error("Live execution is not configured yet, so no trade was placed. Nothing was recorded.");
  }

  if (isPending) {
    return <p className="mt-6 text-sm text-muted-foreground">Loading Mamba Robot…</p>;
  }

  return (
    <div className="mt-6 space-y-5">
      <section className="overflow-hidden rounded-2xl border border-border bg-hero p-5 shadow-lux sm:p-7">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.25em] text-muted-foreground">
          <Bot className="size-4" /> Premium automated trading
        </p>
        <h2 className="mt-2 font-display text-3xl font-black tracking-wide sm:text-4xl">
          MAMBA ROBOT
        </h2>
        <p className="mt-1 text-sm text-muted-foreground sm:text-base">
          Activate. Trade. Relax. Let Mamba Handle the Market.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-border bg-card/70 p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Subscription</p>
            <p className="mt-1 truncate font-display text-base font-bold">
              {activeSub ? activeSub.package_name_snapshot : "None active"}
            </p>
            <p className="text-xs text-muted-foreground">
              {activeSub
                ? `${activeSub.term.replaceAll("_", " ")} · expires ${new Date(activeSub.expires_at).toLocaleDateString()}`
                : "Choose a package below"}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card/70 p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Daily allowance
            </p>
            <p className="mt-1 font-display text-base font-bold">
              {activeSub ? `${usedToday} used · ${remaining} left` : "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              {activeSub ? `of ${allowance} trades today` : "Allowance starts with a package"}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card/70 p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Allowance resets in
            </p>
            <p className="mt-1 flex items-center gap-1 font-display text-base font-bold">
              <Clock3 className="size-4" /> {countdown}
            </p>
            <p className="text-xs text-muted-foreground">Midnight UTC, every day</p>
          </div>
          <div className="rounded-xl border border-border bg-card/70 p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Mamba balance
            </p>
            <p className="mt-1 font-display text-base font-bold">{formatMoney(mambaBalance)}</p>
            <p className="text-xs text-muted-foreground">For Mamba subscriptions</p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Mamba balance
            </p>
            <p className="mt-1 font-display text-3xl font-black">{formatMoney(mambaBalance)}</p>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
              Your Mamba balance is funded by deposits made through this Mamba section. Once the
              company approves a Mamba deposit, the amount appears here, and your subscriptions
              are paid from this balance.
            </p>
          </div>
          <Button variant="gold" onClick={onFundAccount}>
            <Wallet className="mr-2 size-4" /> FUND MY ACCOUNT
          </Button>
        </div>
        {!executionReady && (
          <p className="mt-3 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
            Live trade execution opens once a verified execution service is configured and
            tested. Until then no trade is placed or presented as executed.
          </p>
        )}
      </section>

      {paused && (
        <section className="rounded-2xl border border-border bg-card p-4 text-sm">
          <span className="font-semibold">Mamba is paused.</span>{" "}
          <span className="text-muted-foreground">
            The company has paused Mamba trading. Subscriptions and records are unchanged.
          </span>
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card p-4 shadow-lux sm:p-6">
        <h3 className="font-display text-lg font-bold">Trading terminal</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-medium text-muted-foreground">
            Asset
            <select
              value={asset}
              onChange={(e) => setAsset(e.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              {PAIRS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Direction
            <span className="mt-1 grid grid-cols-2 gap-2">
              {(["BUY", "SELL"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDirection(d)}
                  className={
                    "rounded-lg px-3 py-2 text-sm font-semibold " +
                    (direction === d
                      ? "bg-gold-gradient text-primary-foreground"
                      : "border border-border")
                  }
                >
                  {d}
                </button>
              ))}
            </span>
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Amount (USD)
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            Run time (minutes)
            <input
              value={runMinutes}
              onChange={(e) => setRunMinutes(e.target.value)}
              inputMode="numeric"
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </label>
        </div>
        <Button variant="gold" className="mt-4 w-full sm:w-auto" onClick={placeTrade}>
          PLACE MAMBA TRADE
        </Button>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          A daily allowance is a number of permitted trade executions. It is not a promise of
          profit, and trading always carries risk.
        </p>
      </section>

      <section className="rounded-2xl border border-border bg-hero p-4 sm:p-6">
        <h3 className="flex items-center gap-2 font-display text-lg font-bold">
          <MoonStar className="size-5" /> PLACE TRADE AND GO TO SLEEP
        </h3>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Set a longer run time, up to a full day, and the terminal keeps your instruction in
          view with its remaining time. Trades only execute when a verified live execution
          service is configured; until then nothing is placed or recorded as a trade.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {[60, 240, 480, 1440].map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => setRunMinutes(String(mins))}
              className={
                "rounded-full px-4 py-2 text-sm font-medium " +
                (runMinutes === String(mins)
                  ? "bg-gold-gradient text-primary-foreground"
                  : "border border-border bg-card")
              }
            >
              {mins >= 60 ? `${mins / 60} hours` : `${mins} min`}
            </button>
          ))}
        </div>
      </section>

      {insufficient && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-6">
          <h3 className="font-display text-lg font-bold">INSUFFICIENT WALLET BALANCE</h3>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Your balance</dt>
              <dd className="font-semibold">{formatMoney(balance)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Package price</dt>
              <dd className="font-semibold">{formatMoney(insufficient.price)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Still needed</dt>
              <dd className="font-semibold">{formatMoney(insufficient.price - balance)}</dd>
            </div>
          </dl>
          <div className="mt-4 flex gap-2">
            <Button
              variant="gold"
              onClick={() => {
                setInsufficient(null);
                onFundAccount();
              }}
            >
              <Wallet className="mr-2 size-4" /> FUND MY ACCOUNT
            </Button>
            <Button variant="ghost" onClick={() => setInsufficient(null)}>
              Close
            </Button>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card p-4 shadow-lux sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-lg font-bold">Mamba packages</h3>
          <span className="text-xs text-muted-foreground">
            {(data?.packages ?? []).length} packages · monthly, quarterly, half-year and annual
            subscription plans
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <label className="relative min-w-52 flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search packages"
              className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm"
            />
          </label>
          <select
            value={band}
            onChange={(e) => setBand(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="all">All prices</option>
            <option value="under5">Under $5,000</option>
            <option value="mid">$5,000 to $20,000</option>
            <option value="high">Over $20,000</option>
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="asc">Price: low to high</option>
            <option value="desc">Price: high to low</option>
            <option value="trades">Most trades per day</option>
          </select>
        </div>

        {compare.length > 1 && (
          <div className="mt-4 overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="p-3">Compare</th>
                  {(data?.packages ?? [])
                    .filter((p) => compare.includes(p.id))
                    .map((p) => (
                      <th key={p.id} className="p-3">{p.name}</th>
                    ))}
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Monthly price", (p: MambaPackage) => formatMoney(Number(p.price_usd))],
                    ["Trades per day", (p: MambaPackage) => String(p.daily_trade_allowance)],
                    ["Max trading per day", (p: MambaPackage) => formatMoney(Number(p.max_daily_trading_usd))],
                    ["Strategy level", (p: MambaPackage) => p.strategy_level ?? "—"],
                    ["Priority execution", (p: MambaPackage) => (p.priority_execution ? "Yes" : "No")],
                  ] as const
                ).map(([label, get]) => (
                  <tr key={label} className="border-b border-border last:border-0">
                    <td className="p-3 text-muted-foreground">{label}</td>
                    {(data?.packages ?? [])
                      .filter((p) => compare.includes(p.id))
                      .map((p) => (
                        <td key={p.id} className="p-3 font-medium">{get(p)}</td>
                      ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filteredPackages.map((pkg) => {
            const isCurrent = activeSub?.package_id === pkg.id;
            const price = Number(pkg.price_usd);
            return (
              <article
                key={pkg.id}
                className={
                  "flex flex-col rounded-xl border p-4 " +
                  (isCurrent ? "border-primary bg-hero" : "border-border bg-background")
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <h4 className="font-display text-base font-bold">{pkg.name}</h4>
                  {pkg.priority_execution && (
                    <span className="rounded-full bg-gold-gradient px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-foreground">
                      Priority
                    </span>
                  )}
                </div>
                <p className="mt-1 font-display text-2xl font-black">
                  {formatMoney(price)}
                  <span className="ml-1 text-xs font-medium text-muted-foreground">/ 30 days</span>
                </p>
                <ul className="mt-3 flex-1 space-y-1.5 text-sm text-muted-foreground">
                  <li>{pkg.daily_trade_allowance} trades per day</li>
                  <li>Up to {formatMoney(Number(pkg.max_daily_trading_usd))} trading per day</li>
                  <li>{(pkg.supported_assets ?? []).join(", ") || "Supported assets"}</li>
                  <li>{pkg.strategy_level ?? ""} strategy</li>
                  {(pkg.feature_summary ?? []).slice(0, 2).map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
                <label className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={compare.includes(pkg.id)}
                    onChange={(e) =>
                      setCompare((prev) =>
                        e.target.checked
                          ? [...prev, pkg.id].slice(-3)
                          : prev.filter((id) => id !== pkg.id),
                      )
                    }
                  />
                  Compare
                </label>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button variant="gold" disabled={busy || isCurrent} onClick={() => setConfirmPkg(pkg)}>
                    {isCurrent ? "Current plan" : activeSub ? "Switch" : "Activate"}
                  </Button>
                  <Button
                    variant="goldOutline"
                    disabled={busy}
                    onClick={() => {
                      setPlanMonths(1);
                      setSubscribePkg(pkg);
                    }}
                  >
                    Subscribe
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
        {filteredPackages.length === 0 && (
          <p className="mt-4 text-sm text-muted-foreground">No packages match your filters.</p>
        )}
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          Subscription plans run monthly (30 days), quarterly (90 days), half year (180 days) or
          annual (365 days). Quarterly, half-year and annual plans carry a 10 percent discount.
          Payment is deducted from your Mamba balance. Allowances are permitted executions, never
          a promise of profit.
        </p>
      </section>

      {(data?.annual ?? []).length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-6">
          <h3 className="font-display text-lg font-bold">My annual requests</h3>
          <ul className="mt-3 space-y-2">
            {(data?.annual ?? []).map((r) => {
              const pkg = (data?.packages ?? []).find((p) => p.id === r.package_id);
              return (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                >
                  <span>
                    {pkg?.name ?? "Annual plan"}
                    {r.annual_price_usd ? ` · ${formatMoney(Number(r.annual_price_usd))}` : ""}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="rounded-full border border-border px-2 py-0.5 text-xs font-medium">
                      {r.status.replaceAll("_", " ")}
                    </span>
                    {r.status === "APPROVED_AWAITING_PAYMENT" && pkg && (
                      <Button size="sm" variant="gold" disabled={busy} onClick={() => setPayAnnual(r)}>
                        Pay now
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="rounded-2xl border border-border bg-card p-4 shadow-lux sm:p-6">
        <h3 className="font-display text-lg font-bold">Mamba trade history</h3>
        {(data?.trades ?? []).length === 0 ? (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            No Mamba trades yet. Completed, pending and failed executions will appear here with
            their references. Trading involves risk of capital loss.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Asset</th>
                  <th className="py-2 pr-3">Direction</th>
                  <th className="py-2 pr-3">Result</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Date</th>
                </tr>
              </thead>
              <tbody>
                {(data?.trades ?? []).map((t) => (
                  <tr key={t.id} className="border-b border-border last:border-0">
                    <td className="py-2 pr-3 font-medium">{t.provider_trade_id ?? t.id.slice(0, 8)}</td>
                    <td className="py-2 pr-3">{t.asset_symbol}</td>
                    <td className="py-2 pr-3">{t.direction}</td>
                    <td className="py-2 pr-3">
                      {t.result_amount === null ? "—" : formatMoney(Number(t.result_amount))}
                    </td>
                    <td className="py-2 pr-3">{t.status}</td>
                    <td className="py-2">{new Date(t.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {confirmPkg && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-bold">{confirmPkg.name}</h3>
              <button onClick={() => setConfirmPkg(null)} aria-label="Close">
                <X className="size-5" />
              </button>
            </div>
            {balance < Number(confirmPkg.price_usd) ? (
              <div className="mt-3 space-y-3 text-sm leading-relaxed">
                <h4 className="font-display text-base font-bold">INSUFFICIENT WALLET BALANCE</h4>
                <dl className="grid gap-2">
                  <div className="flex items-center justify-between">
                    <dt className="text-muted-foreground">Your balance</dt>
                    <dd className="font-semibold">{formatMoney(balance)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted-foreground">Package price</dt>
                    <dd className="font-semibold">{formatMoney(Number(confirmPkg.price_usd))}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted-foreground">Still needed</dt>
                    <dd className="font-semibold">
                      {formatMoney(Number(confirmPkg.price_usd) - balance)}
                    </dd>
                  </div>
                </dl>
                <p className="text-muted-foreground">
                  Fund your account first, then come back and activate. Your deposit is credited
                  to your wallet balance once it clears.
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="gold"
                    className="flex-1"
                    onClick={() => {
                      setConfirmPkg(null);
                      onFundAccount();
                    }}
                  >
                    <Wallet className="mr-2 size-4" /> FUND MY ACCOUNT
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmPkg(null)}>
                    Close
                  </Button>
                </div>
              </div>
            ) : !subscriptionsOpen ? (
              <div className="mt-3 space-y-3 text-sm leading-relaxed">
                <dl className="grid gap-2">
                  <div className="flex items-center justify-between">
                    <dt className="text-muted-foreground">Your balance</dt>
                    <dd className="font-semibold">{formatMoney(balance)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted-foreground">Package price</dt>
                    <dd className="font-semibold">{formatMoney(Number(confirmPkg.price_usd))}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted-foreground">Balance after activation</dt>
                    <dd className="font-semibold">
                      {formatMoney(balance - Number(confirmPkg.price_usd))}
                    </dd>
                  </div>
                </dl>
                <p>
                  Your wallet covers this package. Subscriptions open once a verified live
                  execution service is configured and enabled, so activation completes as soon as
                  execution is live. Your wallet has not been charged.
                </p>
                <p className="text-muted-foreground">
                  This protects every member: Mamba packages are sold only when the robot can
                  genuinely execute. You can top up your wallet now through the deposit flow so
                  everything is ready.
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="gold"
                    className="flex-1"
                    onClick={() => {
                      setConfirmPkg(null);
                      onFundAccount();
                    }}
                  >
                    <Wallet className="mr-2 size-4" /> FUND MY ACCOUNT
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmPkg(null)}>
                    Close
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-3 text-sm leading-relaxed">
                <p>
                  <CheckCircle2 className="mr-1 inline size-4" />
                  {formatMoney(Number(confirmPkg.price_usd))} will be charged once from your
                  wallet balance of {formatMoney(balance)}. The subscription runs for 30 days
                  with {confirmPkg.daily_trade_allowance} permitted trades per day.
                </p>
                <p className="text-muted-foreground">
                  An allowance is a number of permitted executions, not a promise of profit.
                </p>
                <div className="flex gap-2">
                  <Button variant="gold" disabled={busy} onClick={() => purchase(confirmPkg)}>
                    Confirm and activate
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmPkg(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {subscribePkg && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-bold">{subscribePkg.name} · Subscribe</h3>
              <button onClick={() => setSubscribePkg(null)} aria-label="Close">
                <X className="size-5" />
              </button>
            </div>
            <div className="mt-3 space-y-3 text-sm leading-relaxed">
              <p className="text-muted-foreground">
                Choose your subscription plan. Payment is deducted from your Mamba balance.
              </p>
              <div className="space-y-2">
                {SUBSCRIPTION_PLANS.map((plan) => {
                  const price = planPrice(Number(subscribePkg.price_usd), plan.months);
                  const selectedPlan = planMonths === plan.months;
                  return (
                    <button
                      key={plan.months}
                      type="button"
                      onClick={() => setPlanMonths(plan.months)}
                      className={
                        "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left " +
                        (selectedPlan ? "border-primary bg-primary/10" : "border-border bg-background")
                      }
                    >
                      <span>
                        <span className="block font-semibold">{plan.label}</span>
                        <span className="block text-xs text-muted-foreground">
                          {plan.days} days · {subscribePkg.daily_trade_allowance} trades per day
                          {plan.months > 1 ? " · 10% discount applied" : ""}
                        </span>
                      </span>
                      <span className="font-display text-base font-bold">{formatMoney(price)}</span>
                    </button>
                  );
                })}
              </div>
              <dl className="grid gap-2 border-t border-border pt-3">
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Your Mamba balance</dt>
                  <dd className="font-semibold">{formatMoney(mambaBalance)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Plan price</dt>
                  <dd className="font-semibold">
                    {formatMoney(planPrice(Number(subscribePkg.price_usd), planMonths))}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-muted-foreground">Mamba balance after payment</dt>
                  <dd className="font-semibold">
                    {formatMoney(
                      mambaBalance - planPrice(Number(subscribePkg.price_usd), planMonths),
                    )}
                  </dd>
                </div>
              </dl>
              {mambaBalance < planPrice(Number(subscribePkg.price_usd), planMonths) ? (
                <div className="space-y-3">
                  <h4 className="font-display text-base font-bold">INSUFFICIENT MAMBA BALANCE</h4>
                  <p className="text-muted-foreground">
                    You still need{" "}
                    {formatMoney(
                      planPrice(Number(subscribePkg.price_usd), planMonths) - mambaBalance,
                    )}{" "}
                    in your Mamba balance for this plan. Fund your account through the Mamba
                    deposit flow first, then come back and subscribe.
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="gold"
                      className="flex-1"
                      onClick={() => {
                        setSubscribePkg(null);
                        onFundAccount();
                      }}
                    >
                      <Wallet className="mr-2 size-4" /> FUND MY ACCOUNT
                    </Button>
                    <Button variant="ghost" onClick={() => setSubscribePkg(null)}>
                      Close
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-muted-foreground">
                    An allowance is a number of permitted executions, not a promise of profit.
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="gold"
                      className="flex-1"
                      disabled={busy}
                      onClick={() => subscribe(subscribePkg, planMonths)}
                    >
                      Confirm subscription
                    </Button>
                    <Button variant="ghost" onClick={() => setSubscribePkg(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {payAnnual && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-lg font-bold">Pay for annual plan</h3>
              <button onClick={() => setPayAnnual(null)} aria-label="Close">
                <X className="size-5" />
              </button>
            </div>
            <div className="mt-3 space-y-3 text-sm leading-relaxed">
              <p>
                Your annual request was approved at{" "}
                {formatMoney(Number(payAnnual.annual_price_usd ?? 0))}. Confirming charges that
                amount once from your wallet and activates 365 days.
              </p>
              <div className="flex gap-2">
                <Button
                  variant="gold"
                  disabled={busy}
                  onClick={() => {
                    const pkg = (data?.packages ?? []).find((p) => p.id === payAnnual.package_id);
                    if (pkg)
                      purchase(
                        { ...pkg, price_usd: payAnnual.annual_price_usd ?? pkg.price_usd },
                        payAnnual.id,
                      );
                  }}
                >
                  Confirm payment
                </Button>
                <Button variant="ghost" onClick={() => setPayAnnual(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
