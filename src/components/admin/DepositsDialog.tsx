import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Loader2, Trash2, X } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatMoney } from "@/lib/countries";
import { CRYPTO_OPTIONS } from "@/lib/transactions";
import { depositMeta, type DepositRequest } from "@/lib/deposits";

// The deposit_requests table is managed in Lovable Cloud and is not part of
// the generated Supabase types, so this module uses a loose client view.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type Named = { name: string; currency: string };

export function DepositsDialog({
  users,
  onClose,
}: {
  users: Record<string, Named>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const { data: rows, isPending } = useQuery({
    queryKey: ["all-deposits"],
    refetchInterval: 15000,
    queryFn: async () => {
      const { data, error } = await db
        .from("deposit_requests")
        .select("id, user_id, amount, method, crypto_key, reference, status, admin_reason, created_at, is_mamba")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as DepositRequest[];
    },
  });

  async function decide(row: DepositRequest, status: "APPROVED" | "REJECTED") {
    const reason = (reasons[row.id] ?? "").trim();
    if (status === "REJECTED" && !reason) {
      toast.error("Type a decline reason — the client will see it");
      return;
    }
    setBusy(row.id);
    const { error } = await db
      .from("deposit_requests")
      .update({ status, admin_reason: status === "REJECTED" ? reason : "" })
      .eq("id", row.id);
    setBusy(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(
      status === "APPROVED"
        ? "Deposit approved — balance credited"
        : "Deposit declined, nothing credited",
    );
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["all-deposits"] }),
      qc.invalidateQueries({ queryKey: ["all-balances"] }),
      qc.invalidateQueries({ queryKey: ["pending-deposits-count"] }),
    ]);
  }

  async function removeRequest(row: DepositRequest) {
    setBusy(row.id);
    const { error } = await db.from("deposit_requests").delete().eq("id", row.id);
    setBusy(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Deposit request deleted");
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["all-deposits"] }),
      qc.invalidateQueries({ queryKey: ["pending-deposits-count"] }),
    ]);
  }

  const pending = rows?.filter((r) => r.status === "PENDING") ?? [];
  const decided = rows?.filter((r) => r.status !== "PENDING") ?? [];

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Approve deposits</DialogTitle>
          <DialogDescription>
            Review client payment claims. Approving credits the amount to the client balance
            exactly once; declining credits nothing and shows the client your reason.
          </DialogDescription>
        </DialogHeader>

        {isPending ? (
          <div className="grid place-items-center py-10">
            <Loader2 className="size-5 animate-spin text-primary" />
          </div>
        ) : (
          <div className="space-y-6">
            <section>
              <h3 className="text-xs uppercase tracking-wider text-muted-foreground">
                Pending ({pending.length})
              </h3>
              {!pending.length && (
                <p className="mt-3 rounded-xl border border-border p-4 text-center text-sm text-muted-foreground">
                  No deposit requests awaiting review.
                </p>
              )}
              <div className="mt-3 space-y-3">
                {pending.map((r) => {
                  const u = users[r.user_id];
                  const coin = CRYPTO_OPTIONS.find((c) => c.key === r.crypto_key);
                  return (
                    <div key={r.id} className="rounded-xl border border-border p-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="flex items-center gap-2 font-medium">
                          {u?.name ?? r.user_id.slice(0, 8)}
                          {r.is_mamba && (
                            <span className="rounded-full bg-gold-gradient px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary-foreground">
                              Mamba deposit
                            </span>
                          )}
                        </p>
                        <p className="font-display text-lg font-bold">
                          {formatMoney(Number(r.amount), u?.currency ?? "USD")}
                        </p>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {r.method === "CRYPTO"
                          ? `${coin?.name ?? "Crypto"} · ${coin?.network ?? ""}`
                          : "Bank transfer"}{" "}
                        · {new Date(r.created_at).toLocaleString()}
                      </p>
                      <p className="mt-2 break-all font-mono text-xs">{r.reference}</p>
                      <Input
                        value={reasons[r.id] ?? ""}
                        onChange={(e) => setReasons((s) => ({ ...s, [r.id]: e.target.value }))}
                        placeholder="Decline reason (required to decline)"
                        className="mt-3"
                      />
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          variant="gold"
                          size="sm"
                          disabled={busy === r.id}
                          onClick={() => decide(r, "APPROVED")}
                        >
                          <Check className="size-3.5" /> Approve
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy === r.id}
                          onClick={() => decide(r, "REJECTED")}
                        >
                          <X className="size-3.5" /> Decline
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section>
              <h3 className="text-xs uppercase tracking-wider text-muted-foreground">Decided</h3>
              {!decided.length && (
                <p className="mt-3 text-center text-xs text-muted-foreground">Nothing yet.</p>
              )}
              <div className="mt-3 space-y-2">
                {decided.map((r) => {
                  const u = users[r.user_id];
                  const meta = depositMeta(r.status);
                  return (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{u?.name ?? r.user_id.slice(0, 8)}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatMoney(Number(r.amount), u?.currency ?? "USD")} ·{" "}
                          {new Date(r.created_at).toLocaleDateString()}
                          {r.is_mamba ? " · Mamba deposit" : ""}
                          {r.admin_reason ? ` · ${r.admin_reason}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={
                            "rounded-full border px-2.5 py-1 text-xs font-medium " + meta.classes
                          }
                        >
                          {meta.label}
                        </span>
                        {r.status === "REJECTED" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy === r.id}
                            onClick={() => removeRequest(r)}
                          >
                            <Trash2 className="size-3.5" /> Delete
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
