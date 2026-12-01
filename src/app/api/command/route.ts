import { route } from "@/lib/api";
import { runCommand } from "@/lib/command";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// POST { text } — the top bar: AI reads the message and creates tasks, money entries, notes, check-ins, progress.
export const POST = route(async (req) => {
  const text = String((await req.json()).text || "").trim().slice(0, 600);
  if (!text) throw new Error("Write something");
  const r = await runCommand(text);
  if (!r.done.length) throw new Error("Samajh nahi aaya. Thoda saaf likho, jaise: kal 5 baje client ko call");
  return r;
});
