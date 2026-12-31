export const KIT_ORDER_DISPLAY_STATUSES = [
  "pending_payment",
  "paid",
  "sent_to_supplier",
  "ready_for_collection",
  "dispatched",
  "completed",
  "cancelled",
  "refunded",
] as const;
export type KitOrderDisplayStatus = (typeof KIT_ORDER_DISPLAY_STATUSES)[number];

export const KIT_PAYMENT_STATUSES = ["pending_payment", "paid", "cancelled", "refunded"] as const;
export type KitPaymentStatus = (typeof KIT_PAYMENT_STATUSES)[number];

export const KIT_FULFILMENT_STATUSES = [
  "none",
  "awaiting_fulfilment",
  "sent_to_supplier",
  "ready_for_collection",
  "dispatched",
  "completed",
  "cancelled",
] as const;
export type KitFulfilmentStatus = (typeof KIT_FULFILMENT_STATUSES)[number];

export const KIT_FULFILMENT_MODES = ["stock", "made_to_order"] as const;
export type KitFulfilmentMode = (typeof KIT_FULFILMENT_MODES)[number];

export const KIT_CATALOGUE_STATUSES = ["active", "archived"] as const;
export type KitCatalogueStatus = (typeof KIT_CATALOGUE_STATUSES)[number];

export type KitPersonalisation = {
  initials?: string | null;
  name?: string | null;
  squadNumber?: number | null;
};

const FULFILMENT_TRANSITIONS: Record<KitFulfilmentStatus, readonly KitFulfilmentStatus[]> = {
  none: ["cancelled"],
  awaiting_fulfilment: ["sent_to_supplier", "cancelled"],
  sent_to_supplier: ["ready_for_collection", "dispatched"],
  ready_for_collection: ["dispatched", "completed"],
  dispatched: ["completed"],
  completed: [],
  cancelled: [],
};

export function snapshotLineTotalPence(input: { unitPricePence: number; quantity: number }): number {
  return input.unitPricePence * input.quantity;
}

export function displayKitOrderStatus(input: {
  paymentStatus: string;
  fulfilmentStatus: string;
}): KitOrderDisplayStatus {
  if (input.paymentStatus === "refunded") return "refunded";
  if (input.paymentStatus === "cancelled" || input.fulfilmentStatus === "cancelled") return "cancelled";
  if (input.paymentStatus === "pending_payment") return "pending_payment";
  if (input.fulfilmentStatus === "sent_to_supplier") return "sent_to_supplier";
  if (input.fulfilmentStatus === "ready_for_collection") return "ready_for_collection";
  if (input.fulfilmentStatus === "dispatched") return "dispatched";
  if (input.fulfilmentStatus === "completed") return "completed";
  return "paid";
}

export function canTransitionKitFulfilment(from: string, to: string): boolean {
  const allowed = FULFILMENT_TRANSITIONS[from as KitFulfilmentStatus];
  return Boolean(allowed?.includes(to as KitFulfilmentStatus));
}

export function resolveSquadNumberPersonalisation(input: {
  allowSquadNumber: boolean;
  requestedNumber?: number | null;
  approvedNumber: number | null;
}): { ok: true; squadNumber: number | null } | { ok: false; error: string } {
  if (!input.allowSquadNumber) {
    if (input.requestedNumber != null) {
      return { ok: false, error: "This item does not allow squad-number personalisation" };
    }
    return { ok: true, squadNumber: null };
  }
  if (input.approvedNumber == null) {
    if (input.requestedNumber != null) {
      return { ok: false, error: "This child does not hold an approved squad number" };
    }
    return { ok: true, squadNumber: null };
  }
  const chosen = input.requestedNumber ?? input.approvedNumber;
  if (chosen !== input.approvedNumber) {
    return { ok: false, error: "Personalisation can only use the child's approved squad number" };
  }
  return { ok: true, squadNumber: chosen };
}

export function normalisePersonalisation(input: {
  allowInitials: boolean;
  allowName: boolean;
  initials?: string | null;
  name?: string | null;
}): { ok: true; initials: string | null; name: string | null } | { ok: false; error: string } {
  const initials = input.initials?.trim().toUpperCase() || null;
  const name = input.name?.trim() || null;
  if (initials && !input.allowInitials) {
    return { ok: false, error: "This item does not allow initials" };
  }
  if (name && !input.allowName) {
    return { ok: false, error: "This item does not allow a name" };
  }
  if (initials && !/^[A-Z]{1,4}$/.test(initials)) {
    return { ok: false, error: "Initials must be 1 to 4 letters" };
  }
  if (name && (name.length < 1 || name.length > 24)) {
    return { ok: false, error: "Personalised name must be 1 to 24 characters" };
  }
  return { ok: true, initials, name };
}

export function formatPersonalisation(value: KitPersonalisation | null | undefined): string {
  if (!value) return "";
  const parts: string[] = [];
  if (value.initials) parts.push(`Initials ${value.initials}`);
  if (value.name) parts.push(`Name ${value.name}`);
  if (value.squadNumber != null) parts.push(`Number ${value.squadNumber}`);
  return parts.join("; ");
}

export function kitOrderRef(seed: string): string {
  const compact = seed.replace(/[^a-zA-Z0-9]/g, "").slice(-8).toUpperCase();
  return `KIT-${compact || "ORDER"}`;
}
