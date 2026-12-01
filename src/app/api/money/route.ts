import { route, today } from "@/lib/api";
import { Transaction, MoneyPlan, PlannedMoney, plain } from "@/lib/db";
import { understand } from "@/lib/money-ai";

export const dynamic = "force-dynamic";
const TYPES = ["income", "expense", "save", "unsave"];

async function plan() {
  return (await MoneyPlan.findOne({ key: "main" })) || (await MoneyPlan.create({ key: "main" }));
}

// GET ?month=YYYY-MM
export const GET = route(async (req) => {
  const { date } = await today();
  const month = new URL(req.url).searchParams.get("month") || date.slice(0, 7);
  const [all, list, p, planned] = await Promise.all([
    Transaction.aggregate([{ $group: { _id: "$type", total: { $sum: "$amount" } } }]),
    Transaction.find({ date: { $gte: `${month}-01`, $lte: `${month}-31` } }).sort({ date: -1, createdAt: -1 }).lean(),
    plan(),
    PlannedMoney.find({ done: false }).sort({ date: 1, createdAt: 1 }).lean(),
  ]);
  const sum = (t: string) => all.find((a: any) => a._id === t)?.total || 0;
  return {
    today: date,
    month,
    balance: sum("income") - sum("expense") - sum("save") + sum("unsave"),
    savings: sum("save") - sum("unsave"),
    transactions: plain(list),
    planned: plain(planned),
    budgets: plain(p.budgets),
    saveTarget: p.saveTarget,
  };
});

// POST { action: "add" | "delete" | "plan", ... }
export const POST = route(async (req) => {
  const b = await req.json();
  if (b.action === "delete") {
    await Transaction.deleteOne({ _id: b.id });
    return { ok: true };
  }
  if (b.action === "plan") {
    const p = await plan();
    if (Array.isArray(b.budgets))
      p.set("budgets", b.budgets.filter((x: any) => x.category && Number(x.limit) > 0).map((x: any) => ({ category: String(x.category), limit: Number(x.limit) })));
    if ("saveTarget" in b) p.saveTarget = Math.max(0, Number(b.saveTarget) || 0);
    await p.save();
    return { ok: true };
  }
  if (b.action === "chat") {
    const text = String(b.text || "").trim().slice(0, 500);
    if (!text) throw new Error("Write something");
    const { date } = await today();
    const r = await understand(text, date);
    if (!r.entries.length) throw new Error("Amount nahi mila. Jaise: 500 fuel");
    const plans = r.entries.filter((e) => e.planned).map(({ planned, ...e }) => ({ ...e, date: e.date || null }));
    const now = r.entries.filter((e) => !e.planned).map(({ planned, ...e }) => e);
    const [a, c] = await Promise.all([now.length ? Transaction.insertMany(now) : [], plans.length ? PlannedMoney.insertMany(plans) : []]);
    return { entries: [...plain(a), ...plain(c).map((x: any) => ({ ...x, planned: true }))], source: r.source };
  }
  if (b.action === "planDone") {
    // The planned money actually moved: record it for today (or the given date) and close the plan.
    const p = await PlannedMoney.findOne({ _id: b.id, done: false });
    if (!p) throw new Error("Already done or removed");
    const d = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : (await today()).date;
    const amount = Number(b.amount) > 0 ? Number(b.amount) : p.amount;
    const t = await Transaction.create({ type: p.type, amount, category: p.category, note: p.note, date: d });
    await PlannedMoney.updateOne({ _id: p._id, done: false }, { done: true });
    return plain(t);
  }
  if (b.action === "planUpdate") {
    const set: Record<string, unknown> = {};
    if ("amount" in b) { if (!(Number(b.amount) > 0)) throw new Error("Enter an amount"); set.amount = Number(b.amount); }
    if ("date" in b) { set.date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : null; set.reminded = false; }
    if ("note" in b) set.note = String(b.note).slice(0, 300);
    if ("category" in b) set.category = String(b.category).slice(0, 40);
    await PlannedMoney.updateOne({ _id: b.id }, set);
    return { ok: true };
  }
  if (b.action === "planDelete") {
    await PlannedMoney.deleteOne({ _id: b.id });
    return { ok: true };
  }
  const amount = Number(b.amount);
  if (!TYPES.includes(b.type)) throw new Error("Invalid type");
  if (!(amount > 0) || amount > 1e10) throw new Error("Enter an amount");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || "")) throw new Error("Invalid date");
  return plain(await Transaction.create({ type: b.type, amount, category: String(b.category || "Other").slice(0, 40), note: String(b.note || "").slice(0, 300), date: b.date }));
});
