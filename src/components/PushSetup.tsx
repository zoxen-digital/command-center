"use client";
import { useEffect, useState } from "react";
import { BellRing, CheckCircle2 } from "lucide-react";
import { api } from "@/lib/client";
import { useApp } from "./Providers";

function keyBytes(b64: string) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** Turns on push for this phone/browser: notifications arrive even when the app is closed. */
export default function PushSetup() {
  const [state, setState] = useState<"loading" | "unsupported" | "off" | "on" | "blocked" | "server">("loading");
  const [busy, setBusy] = useState(false);
  const { toast } = useApp();

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("blocked");
      const info = await api<{ ready: boolean }>("/api/push").catch(() => ({ ready: false }));
      if (!info.ready) return setState("server");
      const reg = await navigator.serviceWorker.ready;
      setState((await reg.pushManager.getSubscription()) ? "on" : "off");
    })();
  }, []);

  async function enable() {
    setBusy(true);
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState("blocked");
      const { publicKey } = await api<{ publicKey: string }>("/api/push");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      await api("/api/push", "POST", { action: "subscribe", sub: sub.toJSON() });
      setState("on");
      await api("/api/push", "POST", { action: "test" });
      toast("Phone notifications on. A test was sent.");
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    try {
      await api("/api/push", "POST", { action: "test" });
      toast("Test sent. Check your notification bar.");
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  return (
    <section className="card p-6 space-y-3">
      <h2 className="font-bold text-heading flex items-center gap-2"><BellRing size={18} /> Phone notifications</h2>
      <p className="text-sm text-muted">Reminders on this phone even when the app is closed. Turn it on once on every phone or computer you use.</p>
      {state === "on" && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-emerald-600 dark:text-emerald-400 flex items-center gap-2"><CheckCircle2 size={16} /> On for this device</span>
          <button className="btn btn-outline btn-sm" onClick={test}>Send test</button>
        </div>
      )}
      {state === "off" && <button className="btn btn-primary" onClick={enable} disabled={busy}>{busy ? "Turning on…" : "Turn on phone notifications"}</button>}
      {state === "blocked" && <p className="text-sm text-red-500">Notifications are blocked. Phone Settings → Apps → Chrome (or Command) → Notifications → Allow, then reload.</p>}
      {state === "server" && <p className="text-sm text-amber-600">Push keys are missing on the server. Add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT in Vercel and redeploy.</p>}
      {state === "unsupported" && <p className="text-sm text-muted">This browser can’t receive push. On iPhone, add the app to the Home Screen first and open it from there.</p>}
    </section>
  );
}
