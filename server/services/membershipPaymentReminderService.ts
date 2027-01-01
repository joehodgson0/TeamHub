import { eq } from "drizzle-orm";
import { membershipPaymentScheduleItems, membershipSubscriptions } from "@shared/schema";
import { remainingSchedulePence } from "@shared/membership-payment-rules";
import { db } from "../db";
import { storage } from "../storage";
import { getEmailProvider } from "../email";

const REMINDER_INTERVAL_DAYS = 7;
const REMINDER_WINDOW_DAYS = 7;

function formatPounds(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

async function markOverdueMembershipItems(now: Date): Promise<number> {
  const items = await db.select().from(membershipPaymentScheduleItems);
  let marked = 0;
  for (const item of items) {
    if (item.status !== "pending") continue;
    if (remainingSchedulePence(item) <= 0) continue;
    if (new Date(item.dueDate).getTime() >= now.getTime()) continue;
    await db.update(membershipPaymentScheduleItems).set({
      status: "overdue",
      updatedAt: now,
    }).where(eq(membershipPaymentScheduleItems.id, item.id));
    marked += 1;
  }
  return marked;
}

export async function sendMembershipInstalmentReminder(scheduleItemId: string): Promise<{ success: boolean; error?: string }> {
  const [item] = await db.select().from(membershipPaymentScheduleItems)
    .where(eq(membershipPaymentScheduleItems.id, scheduleItemId));
  if (!item) return { success: false, error: "Schedule item not found" };
  if (remainingSchedulePence(item) <= 0 || item.status === "cancelled") {
    return { success: false, error: "This instalment does not require a reminder" };
  }
  const [subscription] = await db.select().from(membershipSubscriptions)
    .where(eq(membershipSubscriptions.id, item.subscriptionId));
  if (!subscription) return { success: false, error: "Membership not found" };
  const [player, parent] = await Promise.all([
    storage.getPlayer(item.playerId),
    storage.getUser(subscription.parentUserId),
  ]);
  if (!parent?.email) return { success: false, error: "Parent has no email on file" };

  const appUrl = process.env.APP_URL || "http://localhost:5000";
  const payUrl = `${appUrl}/memberships?playerId=${encodeURIComponent(item.playerId)}&pay=first`;
  const dueDateStr = new Date(item.dueDate).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const isOverdue = item.status === "overdue" || new Date(item.dueDate) < new Date();
  const amount = remainingSchedulePence(item);
  const subject = isOverdue
    ? `Overdue membership payment for ${player?.name || "your child"}`
    : `Membership payment reminder for ${player?.name || "your child"}`;
  const text = isOverdue
    ? `Hi ${parent.firstName || "there"},\n\nThe membership payment of ${formatPounds(amount)} for ${player?.name || "your child"} (${item.description}) was due on ${dueDateStr} and is now overdue.\n\nPlease pay here: ${payUrl}\n\nThanks,\nTeamHub`
    : `Hi ${parent.firstName || "there"},\n\nA membership payment of ${formatPounds(amount)} for ${player?.name || "your child"} (${item.description}) is due on ${dueDateStr}.\n\nYou can pay here: ${payUrl}\n\nThanks,\nTeamHub`;

  const result = await getEmailProvider().sendEmail({ to: parent.email, subject, text });
  if (result.success) {
    await db.update(membershipPaymentScheduleItems).set({
      lastReminderSentAt: new Date(),
      reminderCount: (item.reminderCount || 0) + 1,
      updatedAt: new Date(),
    }).where(eq(membershipPaymentScheduleItems.id, item.id));
  }
  return result;
}

export async function runMembershipPaymentSweep(now = new Date()) {
  const markedOverdue = await markOverdueMembershipItems(now);
  const windowEnd = new Date(now);
  windowEnd.setDate(windowEnd.getDate() + REMINDER_WINDOW_DAYS);
  const items = await db.select().from(membershipPaymentScheduleItems);
  let remindersSent = 0;
  let errors = 0;
  for (const item of items) {
    if (remainingSchedulePence(item) <= 0 || item.status === "cancelled" || item.status === "paid") continue;
    const due = new Date(item.dueDate);
    const isOverdue = item.status === "overdue" || due < now;
    if (!isOverdue && due > windowEnd) continue;
    if (item.lastReminderSentAt) {
      const elapsedDays = (now.getTime() - new Date(item.lastReminderSentAt).getTime()) / (24 * 60 * 60 * 1000);
      if (elapsedDays < REMINDER_INTERVAL_DAYS) continue;
    }
    const result = await sendMembershipInstalmentReminder(item.id);
    if (result.success) remindersSent += 1;
    else errors += 1;
  }
  return { markedOverdue, remindersSent, errors };
}

let intervalHandle: NodeJS.Timeout | null = null;

export function startMembershipPaymentReminderService(intervalMs = 6 * 60 * 60 * 1000): void {
  if (intervalHandle) return;
  runMembershipPaymentSweep().catch((err) => console.error("[membership-payment-reminder] Initial sweep failed:", err));
  intervalHandle = setInterval(() => {
    runMembershipPaymentSweep().catch((err) => console.error("[membership-payment-reminder] Sweep failed:", err));
  }, intervalMs);
  console.log(`[membership-payment-reminder] Started (interval: ${intervalMs}ms)`);
}
