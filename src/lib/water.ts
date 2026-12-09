import { Settings, Tracker, TrackerDay } from "./db";
import { sendPush } from "./push";

/** Hours (0-23) that get a reminder, e.g. from 17 to 5 = 17,18,...,23,0,...,5. */
export function inWindow(hour: number, from: number, to: number) {
  return from <= to ? hour >= from && hour <= to : hour >= from || hour <= to;
}

/**
 * Hourly "drink water" push inside the chosen window (default 5 PM - 5 AM).
 * One per hour (sent in the first 15 minutes, so a late cron still sends it). Stops for the day once the goal is reached.
 */
export async function waterTick(s: any, today: string, now: number) {
  if (!s.waterReminders) return null;
  const hour = Math.floor(now / 60);
  if (now % 60 >= 15 || !inWindow(hour, s.waterFrom ?? 17, s.waterTo ?? 5)) return null;
  const key = `${today} ${hour}`;
  const claimed = await Settings.updateOne({ key: "main", lastWaterPing: { $ne: key } }, { lastWaterPing: key });
  if (!claimed.modifiedCount) return null;

  const t = ((await Tracker.findOne({ kind: "amount", name: /water|paani|pani/i }).lean()) as any) || null;
  const target = t?.target || 4;
  const unit = t?.unit || "L";
  const had = t ? (((await TrackerDay.findOne({ trackerId: t._id, day: today }).lean()) as any)?.amount || 0) : 0;
  if (t && had >= target) return "water: goal already reached";

  const left = Math.round((target - had) * 100) / 100;
  await sendPush({
    title: "💧 Paani piyo",
    body: t ? `Aaj ${had} / ${target} ${unit}. Abhi ${left} ${unit} baaki.` : "Ek glass paani pee lo.",
    url: "/streak",
    tag: "water", // replaces the previous water reminder instead of stacking
    ...(t ? { actions: [{ action: "water:0.25", title: "+250 ml" }, { action: "water:0.5", title: "+0.5 L" }], data: { trackerId: String(t._id), day: today } } : {}),
  });
  return `water reminder ${hour}:00`;
}
