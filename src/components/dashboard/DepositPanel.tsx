import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Building2, CheckCircle2, Copy, Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/countries";
import { CRYPTO_OPTIONS } from "@/lib/transactions";
import { depositMeta, type DepositRequest } from "@/lib/deposits";

// The deposit_requests table is managed in Lovable Cloud and is not part of
// the generated Supabase types, so this module uses a loose client view.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function useMyDeposits() {
  return useQuery({
    queryKey: ["my-deposits"],
    refetchInterval: 15000,
    queryFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return [] as DepositRequest[];
      const { data } = await db
        .from("deposit_requests")
        .select("id, user_id, amount, method, crypto_key, reference, status, admin_reason, created_at, is_mamba")
        .eq("user_id", auth.user.id)
        .order("created_at", { ascending: false });
      return (data ?? []) as DepositRequest[];
    },
  });
}

export function DepositPanel({ currency, mamba = false }: { currency: string; mamba?: boolean }) {
  const qc = useQueryClient();
  const [method, setMethod] = useState<"bank" | "crypto">("bank");
  const [coin, setCoin] = useState(CRYPTO_OPTIONS[0]!.key);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const { data: requests } = useMyDeposits();
  const selected = CRYPTO_OPTIONS.find((c) => c.key === coin)!;

  function copy(value: string, label: string) {
    navigator.clipboard.writeText(value).then(
      () => toast.success(`${label} copied`),
      () => toast.error("Copy failed"),
    );
  }

  async function submitPaid() {
    const value = Number(amount);
    if (!value || value <= 0) {
      toast.error("Enter the amount you paid");
      return;
    }
    if (!reference.trim()) {
      toast.error(
        method === "crypto"
          ? "Enter the transaction hash or the wallet you sent from"
          : "Enter your sender name or the transfer reference",
      );
      return;
    }
    setSaving(true);
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await db.from("deposit_requests").insert({
      user_id: auth.user!.id,
      amount: value,
      method: method === "crypto" ? "CRYPTO" : "BANK",
      crypto_key: method === "crypto" ? coin : "",
      reference: reference.trim(),
      is_mamba: mamba,
    });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setAmount("");
    setReference("");
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["my-deposits"] }),
      qc.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
    toast.success(
      mamba
        ? "Payment submitted — pending approval. Once approved it is credited to your Mamba balance."
        : "Payment submitted — pending approval. Your balance is credited once the company approves it.",
    );
  }

  return (
    <div className="space-y-5">
      {mamba && (
        <div className="rounded-xl border border-primary/40 bg-primary/10 p-4">
          <p className="flex items-center gap-2 font-display text-base font-semibold">
            <Bot className="size-4 text-primary" /> Mamba deposit
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            This deposit is for your Mamba Robot balance. Once the company approves it, the amount
            is credited to your Mamba balance and your total balance.
          </p>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <MethodCard
          active={method === "bank"}
          onClick={() => setMethod("bank")}
          icon={Building2}
          title="Bank transfer"
          sub={`Deposit in ${currency} · 1–3 business days`}
        />
        <MethodCard
          active={method === "crypto"}
          onClick={() => setMethod("crypto")}
          icon={Wallet}
          title="Crypto"
          sub="BNB, Solana, Polygon, BTC, ETH · minutes"
        />
      </div>

      {method === "bank" ? (
        <div className="rounded-xl border border-border bg-secondary/40 p-4 text-sm">
          <p className="font-medium">Bank transfer instructions</p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Contact your account manager to receive the settlement bank details for {currency}{" "}
            deposits. Transfers are credited to your balance once cleared.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <label className="block text-sm">
            <span className="text-muted-foreground">Select crypto</span>
            <select
              value={coin}
              onChange={(e) => setCoin(e.target.value)}
              className="mt-1.5 h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {CRYPTO_OPTIONS.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name} ({c.network})
                </option>
              ))}
            </select>
          </label>

          <div className="rounded-xl border border-border bg-secondary/40 p-4">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              {selected.name} deposit address · {selected.network}
            </p>
            <p className="mt-2 break-all font-mono text-sm">{selected.address}</p>
            <Button
              variant="goldOutline"
              size="sm"
              className="mt-3"
              onClick={() => copy(selected.address, "Address")}
            >
              <Copy className="size-3.5" /> Copy address
            </Button>

            {selected.memo && (
              <div className="mt-4 border-t border-border pt-4">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                  Destination tag / memo (required)
                </p>
                <p className="mt-2 font-mono text-sm">{selected.memo}</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => copy(selected.memo!, "Memo")}
                >
                  <Copy className="size-3.5" /> Copy memo
                </Button>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Send only {selected.name} over {selected.network}. Your balance is credited after
            network confirmation.
          </p>
        </div>
      )}

      <div className="space-y-4 rounded-xl border border-border bg-secondary/40 p-4">
        <p className="text-sm font-medium">Already paid? Tell the company</p>
        <label className="block text-sm">
          <span className="text-muted-foreground">Amount you paid ({currency})</span>
          <Input
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className="mt-1.5"
          />
        </label>
        <label className="block text-sm">
          <span className="text-muted-foreground">
            {method === "crypto"
              ? "Transaction hash or wallet you sent from"
              : "Sender name or transfer reference"}
          </span>
          <Input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder={
              method === "crypto" ? "Paste the transaction hash" : "Your name or the transfer reference"
            }
            className="mt-1.5"
          />
        </label>
        <Button variant="gold" className="w-full sm:w-auto" onClick={submitPaid} disabled={saving}>
          {saving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <CheckCircle2 className="size-4" />
          )}{" "}
          I HAVE PAID
        </Button>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Only tap I HAVE PAID after you have completed the payment. Your payment stays pending
          until the company approves it, and{" "}
          {mamba ? "your Mamba balance" : "your balance"} is credited only on approval. If the
          company declines it, no amount is credited and you will see the reason below.
        </p>
      </div>

      <div>
        <h3 className="font-display text-base font-semibold">Your deposit requests</h3>
        <DepositList rows={requests ?? []} currency={currency} />
      </div>
    </div>
  );
}

export function DepositList({
  rows,
  currency,
}: {
  rows: DepositRequest[];
  currency: string;
}) {
  if (!rows.length) {
    return (
      <p className="mt-3 rounded-xl border border-border bg-secondary/30 p-4 text-center text-sm text-muted-foreground">
        No deposit requests yet.
      </p>
    );
  }
  return (
    <ul className="mt-3 space-y-3">
      {rows.map((r) => {
        const meta = depositMeta(r.status);
        const coin = CRYPTO_OPTIONS.find((c) => c.key === r.crypto_key);
        return (
          <li key={r.id} className="rounded-xl border border-border bg-secondary/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-display text-lg font-semibold">
                  {formatMoney(Number(r.amount), currency)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {r.method === "CRYPTO"
                    ? `${coin?.name ?? "Crypto"} · ${coin?.network ?? ""}`
                    : "Bank transfer"}{" "}
                  · {new Date(r.created_at).toLocaleString()}
                  {r.is_mamba ? " · Mamba deposit" : ""}
                </p>
              </div>
              <span
                className={
                  "shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium " + meta.classes
                }
              >
                {meta.label}
              </span>
            </div>
            <p className="mt-2 break-all font-mono text-xs text-muted-foreground">{r.reference}</p>
            {r.status === "REJECTED" && (
              <p className="mt-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                Declined: {r.admin_reason || "No reason provided."} No amount was credited to your
                balance.
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function MethodCard({
  active,
  onClick,
  icon: Icon,
  title,
  sub,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Wallet;
  title: string;
  sub: string;
}) {
  return (
    <button
      onClick={onClick}
      className={
        "flex items-start gap-3 rounded-xl border p-4 text-left transition-colors " +
        (active ? "border-primary bg-primary/10" : "border-border bg-secondary/40")
      }
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span className="mt-1 block text-xs text-muted-foreground">{sub}</span>
      </span>
    </button>
  );
}
