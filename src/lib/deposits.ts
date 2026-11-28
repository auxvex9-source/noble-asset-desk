export type DepositStatus = "PENDING" | "APPROVED" | "REJECTED";

export const DEPOSIT_META: Record<
  DepositStatus,
  { label: string; classes: string }
> = {
  PENDING: {
    label: "Pending approval",
    classes: "border-primary/40 bg-primary/10 text-primary",
  },
  APPROVED: {
    label: "Approved",
    classes: "border-success/40 bg-success/10 text-success",
  },
  REJECTED: {
    label: "Declined",
    classes: "border-destructive/40 bg-destructive/10 text-destructive",
  },
};

export function depositMeta(status: string | null | undefined) {
  return DEPOSIT_META[(status as DepositStatus) ?? "PENDING"] ?? DEPOSIT_META.PENDING;
}

export type DepositRequest = {
  id: string;
  user_id: string;
  amount: number;
  method: string;
  crypto_key: string;
  reference: string;
  status: string;
  admin_reason: string;
  created_at: string;
  is_mamba: boolean;
};
