import { Project, Task, Note, Tracker, TrackerDay, Transaction, PlannedMoney, Activity, getSettings } from "./db";
import { geminiJSON } from "./gemini";
import { clean as cleanMoney } from "./money-ai";
import { CATEGORY_NAMES, money } from "./money";
import { parseQuick } from "./parse";
import { nowIn, fmtTime, fmtDate } from "./dates";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const REPEATS = ["none", "daily", "weekdays", "weekly", "monthly"];
const PRIORITIES = ["low", "medium", "high"];

export function system(today: string, time: string, projects: any[], trackers: any[]) {
  return `You are the command box of a personal dashboard for a user in Pakistan. They type short commands in English, Roman Urdu/Hindi, or a mix. Turn the message into actions. Today is ${today} (${new Date(today + "T00:00").toLocaleDateString("en-GB", { weekday: "long" })}), time now ${time}.

Projects (use the id): ${JSON.stringify(projects.map((p) => ({ id: String(p._id), name: p.name, phases: p.phases })))}
Streak trackers (use the id): ${JSON.stringify(trackers.map((t) => ({ id: String(t._id), name: t.name, kind: t.kind, unit: t.unit })))}

Return JSON: {"actions":[...]} using these shapes:
- {"kind":"task","title":string,"date":"YYYY-MM-DD"|null,"time":"HH:mm"|null,"priority":"low|medium|high","repeat":"none|daily|weekdays|weekly|monthly","projectId":string|null,"notes":string}
  A to-do or reminder. "kal" = tomorrow, "parso" = day after. Time said but no date: today. No date at all: null (backlog). "5 baje" with no am/pm: 1-6 means PM.
- {"kind":"money","type":"income|expense|save|unsave","amount":number,"category":string,"date":"YYYY-MM-DD"|"","note":string,"planned":boolean}
  Money that moved, or a planned future payment (planned=true, "lagane hain", "dena hai"). For money already spent "kal" = yesterday. Categories: ${CATEGORY_NAMES.join(", ")}. Trading/stocks/crypto/gold/committee = expense "Investment". "2k" = 2000.
- {"kind":"note","title":string,"body":string,"projectId":string|null}  An idea or note to remember (not a to-do).
- {"kind":"check","trackerId":string,"status":"done"|"missed"}  Check in a yes/no streak for today.
- {"kind":"add","trackerId":string,"amount":number}  Add to an amount tracker today, e.g. "1 litre paani piya" -> water +1.
- {"kind":"progress","projectId":string,"progress":0-100}  Set a project's progress percent.
- {"kind":"phase","projectId":string,"phase":number}  Move a project to a phase (0-based index in its phases).
Rules: one message may hold several actions. Match project and tracker names loosely (e.g. "game" = "Horror Game", "crm" = the CRM project). Write titles and notes in the language the user used, cleaned up. Never invent amounts or dates. If nothing fits, return {"actions":[]}.`;
}

/** Runs one command message. Returns a short line per thing done. */
export async function runCommand(text: string) {
  const s = await getSettings();
  const { date: today, minutes } = nowIn(s.timezone || "Asia/Karachi");
  const [projects, trackers] = await Promise.all([Project.find({}, { name: 1, phases: 1, source: 1 }).lean(), Tracker.find({}, { name: 1, kind: 1, unit: 1 }).lean()]);
  const pmap = new Map((projects as any[]).map((p) => [String(p._id), p]));
  const tmap = new Map((trackers as any[]).map((t) => [String(t._id), t]));
  const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

  let actions: any[] = [];
  let source: "ai" | "rules" = "ai";
  try {
    const r = await geminiJSON(system(today, time, projects as any[], trackers as any[]), text);
    actions = Array.isArray(r?.actions) ? r.actions.slice(0, 10) : [];
  } catch (e) {
    console.error("[command]", (e as Error).message);
    source = "rules";
  }
  // No AI (no key, limit, error): keep the old behaviour and treat it as a task.
  if (source === "rules") {
    const p = parseQuick(text, today);
    const proj = p.projectQuery ? (projects as any[]).find((x) => x.name.toLowerCase().includes(p.projectQuery!.toLowerCase())) : null;
    actions = p.title ? [{ kind: "task", title: p.title, date: p.date, time: p.time, priority: p.priority, repeat: p.repeat, projectId: proj ? String(proj._id) : null, remindBefore: p.remindBefore }] : [];
  }

  const done: string[] = [];
  for (const a of actions) {
    try {
      if (a.kind === "task" && String(a.title || "").trim()) {
        const date = YMD.test(a.date || "") ? a.date : null;
        const t = await Task.create({
          title: String(a.title).trim().slice(0, 200), notes: String(a.notes || "").slice(0, 1000), date,
          time: date && HM.test(a.time || "") ? a.time : null,
          priority: PRIORITIES.includes(a.priority) ? a.priority : "medium",
          repeat: date && REPEATS.includes(a.repeat) ? a.repeat : "none",
          projectId: pmap.has(a.projectId) ? a.projectId : null,
          ...(Number.isFinite(a.remindBefore) ? { remindBefore: a.remindBefore } : {}),
        });
        done.push(`Task: ${t.title}${date ? ` · ${date === today ? "today" : fmtDate(date)}` : " · backlog"}${t.time ? ` ${fmtTime(t.time)}` : ""}`);
      } else if (a.kind === "money") {
        const [m] = cleanMoney([a], today, text);
        if (!m) continue;
        const { planned, ...entry } = m;
        if (planned) await PlannedMoney.create({ ...entry, date: entry.date || null });
        else await Transaction.create(entry);
        done.push(`${planned ? "Planned" : entry.type === "income" ? "Income" : entry.type === "expense" ? "Spent" : entry.type === "save" ? "Saved" : "From savings"}: ${money(entry.amount)} ${entry.category}`);
      } else if (a.kind === "note" && String(a.body || a.title || "").trim()) {
        await Note.create({ title: String(a.title || "").slice(0, 200), body: String(a.body || "").slice(0, 5000), projectId: pmap.has(a.projectId) ? a.projectId : null });
        done.push(`Note: ${String(a.title || a.body).slice(0, 60)}`);
      } else if (a.kind === "check" && tmap.get(a.trackerId)?.kind === "check" && ["done", "missed"].includes(a.status)) {
        await TrackerDay.updateOne({ trackerId: a.trackerId, day: today }, { $set: { status: a.status } }, { upsert: true });
        done.push(`${tmap.get(a.trackerId).name}: ${a.status === "done" ? "done today" : "reset"}`);
      } else if (a.kind === "add" && tmap.get(a.trackerId)?.kind === "amount" && Number(a.amount) > 0 && Number(a.amount) < 1000) {
        await TrackerDay.updateOne({ trackerId: a.trackerId, day: today }, { $inc: { amount: Number(a.amount) } }, { upsert: true });
        const t = tmap.get(a.trackerId);
        done.push(`${t.name}: +${Number(a.amount)} ${t.unit}`);
      } else if ((a.kind === "progress" || a.kind === "phase") && pmap.get(a.projectId)?.source === "studio") {
        done.push(`${pmap.get(a.projectId).name}: progress Studio mein badlo`);
      } else if (a.kind === "progress" && pmap.has(a.projectId) && Number.isFinite(Number(a.progress))) {
        const v = Math.max(0, Math.min(100, Math.round(Number(a.progress))));
        await Project.updateOne({ _id: a.projectId }, { progress: v });
        await Activity.create({ day: today, projectId: a.projectId, text: `Progress → ${v}%` });
        done.push(`${pmap.get(a.projectId).name}: ${v}%`);
      } else if (a.kind === "phase" && pmap.has(a.projectId)) {
        const p = pmap.get(a.projectId);
        const i = Math.round(Number(a.phase));
        if (!(i >= 0 && i < (p.phases?.length || 0))) continue;
        await Project.updateOne({ _id: a.projectId }, { phase: i });
        await Activity.create({ day: today, projectId: a.projectId, text: `Phase → ${p.phases[i]}` });
        done.push(`${p.name}: ${p.phases[i]}`);
      }
    } catch (e) {
      console.error("[command action]", a?.kind, (e as Error).message);
    }
  }
  return { done, source };
}
