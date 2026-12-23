import "server-only";

import type { createAdminClient } from "@/lib/db/admin";
import { describeSlot, justEnded, startingSoon, type ClassSlot } from "@/lib/engine/classes";
import { formatClock, localDay } from "@/lib/engine/dates";
import { pushToOwner } from "@/lib/push/owner";

type Admin = ReturnType<typeof createAdminClient>;

/** A few ways of saying it, so the same class every Tuesday does not read like a bell. */
const SOON = [
  (s: string, at: string) => `${s} at ${at}, sir. Ten minutes. Do try to be seen.`,
  (s: string, at: string) => `${s} begins at ${at}. Your attendance thanks you in advance.`,
  (s: string, at: string) => `Class, sir: ${s}, ${at}. The bed will still be there afterwards.`,
];

/** Whether this reminder has gone already; claims it if not. */
async function claim(admin: Admin, userId: string, kind: string, key: string): Promise<boolean> {
  const { error } = await admin.from("notifications_sent").insert({ user_id: userId, kind, dedupe_key: key });
  return !error;
}

/**
 * From the every-minute ping: a heads-up ten minutes before each class, and
 * after it, a notification asking whether he went (two buttons; the service
 * worker records the answer through /api/attendance).
 */
export async function classReminders(admin: Admin, now: Date): Promise<number> {
  const { data: rows, error } = await admin.from("classes").select("*");
  if (error || !rows || rows.length === 0) return 0;

  const byUser = new Map<string, ClassSlot[]>();
  for (const row of rows) {
    const list = byUser.get(row.user_id) ?? [];
    list.push({
      id: row.id,
      course: row.course,
      title: row.title,
      room: row.room,
      weekday: row.weekday,
      startMin: row.start_min,
      endMin: row.end_min,
    });
    byUser.set(row.user_id, list);
  }

  const day = localDay(now);
  let sent = 0;

  for (const [userId, slots] of byUser) {
    for (const slot of startingSoon(slots, now)) {
      if (!(await claim(admin, userId, "class_soon", `${day}:${slot.id}`))) continue;
      const line = SOON[slot.startMin % SOON.length](describeSlot(slot), formatClock(slot.startMin));
      const { data: message } = await admin
        .from("butler_messages")
        .insert({ user_id: userId, role: "assistant", content: line, channel: "push", proactive: true, event: "class", url: "/butler" })
        .select("id")
        .single();
      const result = await pushToOwner(
        admin,
        userId,
        { title: slot.course, body: line, url: message ? `/butler?m=${message.id}` : "/butler", tag: `class-${slot.id}`, butler: true },
        { TTL: 10 * 60, urgency: "high" },
      );
      sent += result.sent;
    }

    for (const slot of justEnded(slots, now)) {
      if (!(await claim(admin, userId, "class_check", `${day}:${slot.id}`))) continue;
      const result = await pushToOwner(
        admin,
        userId,
        {
          title: slot.course,
          body: `Did you go to ${slot.course} at ${formatClock(slot.startMin)}?`,
          url: "/butler#classes",
          tag: `attend-${slot.id}`,
          actions: [
            { action: "attended", title: "Went" },
            { action: "missed", title: "Skipped" },
          ],
          data: { attendance: { course: slot.course, day, startMin: slot.startMin } },
        },
        { TTL: 12 * 3_600, urgency: "normal" },
      );
      sent += result.sent;
    }
  }

  return sent;
}
