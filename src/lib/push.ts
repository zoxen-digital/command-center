import webpush from "web-push";
import { Notification, PushSub } from "./db";

export const pushReady = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

let configured = false;
function setup() {
  if (configured || !pushReady()) return pushReady();
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@example.com", process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  configured = true;
  return true;
}

/** Sends to every subscribed phone/browser. Dead subscriptions are removed. Never throws. */
export async function sendPush(payload: { title: string; body?: string; url?: string; tag?: string; actions?: { action: string; title: string }[]; data?: Record<string, string> }) {
  if (!setup()) return 0;
  const subs = (await PushSub.find().lean()) as any[];
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), { TTL: 3600, urgency: "high" });
        sent++;
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) await PushSub.deleteOne({ _id: s._id });
        else console.error("[push]", e?.statusCode, e?.body || e?.message);
      }
    }),
  );
  return sent;
}

/** In-app notification + push to the phone (also when the app is closed). */
export async function notify(n: { title: string; body?: string; taskId?: string; url?: string }) {
  const doc = await Notification.create({ title: n.title, body: n.body || "", taskId: n.taskId || null });
  await sendPush({ title: n.title, body: n.body, url: n.url || "/", tag: String(doc._id) });
  return doc;
}
