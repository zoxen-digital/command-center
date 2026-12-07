import { route } from "@/lib/api";
import { PushSub } from "@/lib/db";
import { pushReady, sendPush } from "@/lib/push";

export const dynamic = "force-dynamic";

// GET -> public key (safe to share) and whether push is set up on the server
export const GET = route(async () => ({ ready: pushReady(), publicKey: process.env.VAPID_PUBLIC_KEY || "", devices: await PushSub.countDocuments() }));

// POST { action: "subscribe", sub } | { action: "unsubscribe", endpoint } | { action: "test" }
export const POST = route(async (req) => {
  const b = await req.json();
  if (b.action === "subscribe") {
    const s = b.sub;
    if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) throw new Error("Invalid subscription");
    await PushSub.updateOne({ endpoint: s.endpoint }, { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, ua: String(req.headers.get("user-agent") || "").slice(0, 200) }, { upsert: true });
    return { ok: true };
  }
  if (b.action === "unsubscribe") {
    await PushSub.deleteOne({ endpoint: String(b.endpoint || "") });
    return { ok: true };
  }
  if (b.action === "test") {
    if (!pushReady()) throw new Error("Push keys are not set on the server (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).");
    const sent = await sendPush({ title: "✅ Phone notifications work", body: "You will get reminders even when the app is closed.", url: "/settings", tag: "test" });
    if (!sent) throw new Error("No phone is subscribed yet");
    return { sent };
  }
  throw new Error("Unknown action");
});
