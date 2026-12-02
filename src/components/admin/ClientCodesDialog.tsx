import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";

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
import { CODE_STEPS, EMPTY_CODES, type ClientCodes } from "@/lib/client-codes";

// The client_codes table is managed in Lovable Cloud and is not part of
// the generated Supabase types, so this module uses a loose client view.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type Named = { name: string; email: string };

export function ClientCodesDialog({
  users,
  onClose,
}: {
  users: Record<string, Named>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [userId, setUserId] = useState("");
  const [codes, setCodes] = useState<ClientCodes>(EMPTY_CODES);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasRow, setHasRow] = useState(false);

  const userList = Object.entries(users).map(([id, u]) => ({ id, ...u }));

  useEffect(() => {
    if (!userId) {
      setCodes(EMPTY_CODES);
      setHasRow(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      const { data, error } = await db
        .from("client_codes")
        .select("cot_code, imf_code, tax_code, apt_code, nrt_code, pin_code")
        .eq("user_id", userId)
        .maybeSingle();
      if (cancelled) return;
      setLoading(false);
      if (error) {
        toast.error(error.message);
        return;
      }
      if (data) {
        setHasRow(true);
        setCodes({
          cot: data.cot_code ?? "",
          imf: data.imf_code ?? "",
          tax: data.tax_code ?? "",
          apt: data.apt_code ?? "",
          nrt: data.nrt_code ?? "",
          pin: data.pin_code ?? "",
        });
      } else {
        setHasRow(false);
        setCodes(EMPTY_CODES);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function save() {
    if (!userId) {
      toast.error("Select a client first");
      return;
    }
    for (const step of CODE_STEPS) {
      const value = codes[step.key].trim();
      if (value && !/^\d{5,}$/.test(value)) {
        toast.error(`${step.label} must be at least 5 digits, numbers only`);
        return;
      }
    }
    setSaving(true);
    const payload = {
      user_id: userId,
      cot_code: codes.cot.trim(),
      imf_code: codes.imf.trim(),
      tax_code: codes.tax.trim(),
      apt_code: codes.apt.trim(),
      nrt_code: codes.nrt.trim(),
      pin_code: codes.pin.trim(),
    };
    const { error } = await db
      .from("client_codes")
      .upsert(payload, { onConflict: "user_id" });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setHasRow(true);
    qc.invalidateQueries({ queryKey: ["client-codes"] });
    toast.success("Client codes saved");
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-5 text-primary" />
            Client codes
          </DialogTitle>
          <DialogDescription>
            Set the withdrawal codes for a client. During withdrawal the client
            enters each code one step at a time, in order: COT, IMF, TAX, APT,
            NRT, then the PIN. A wrong code shows a code error and the
            withdrawal does not go through.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <label className="block text-sm">
            <span className="font-medium">Select client</span>
            <select
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">Choose a client…</option>
              {userList.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} · {u.email}
                </option>
              ))}
            </select>
          </label>

          {userId && (
            <>
              {loading ? (
                <div className="grid place-items-center py-6">
                  <Loader2 className="size-5 animate-spin text-primary" />
                </div>
              ) : (
                <div className="space-y-3">
                  {CODE_STEPS.map((step) => (
                    <label key={step.key} className="block text-sm">
                      <span className="text-muted-foreground">{step.label}</span>
                      <Input
                        value={codes[step.key]}
                        onChange={(e) =>
                          setCodes((c) => ({
                            ...c,
                            [step.key]: e.target.value.replace(/[^\d]/g, ""),
                          }))
                        }
                        placeholder="At least 5 digits"
                        inputMode="numeric"
                        autoComplete="off"
                        className="mt-1.5"
                      />
                    </label>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    {hasRow
                      ? "Codes are set for this client. Edit any field and save to change them."
                      : "No codes set for this client yet."}{" "}
                    Leave a code blank if that step should not be asked. A client
                    with no codes set can withdraw without code steps.
                  </p>
                  <Button variant="gold" className="w-full" onClick={save} disabled={saving}>
                    {saving ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <KeyRound className="size-4" />
                    )}{" "}
                    Save codes
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
