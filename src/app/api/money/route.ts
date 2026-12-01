import { route, today } from "@/lib/api";
import { Transaction, MoneyPlan, plain } from "@/lib/db";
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
  const [all, list, p] = await Promise.all([
    Transaction.aggregate([{ $group: { _id: "$type", total: { $sum: "$amount" } } }]),
    Transaction.find({ date: { $gte: `${month}-01`, $lte: `${month}-31` } }).sort({ date: -1, createdAt: -1 }).lean(),
    plan(),
  ]);
  const sum = (t: string) => all.find((a: any) => a._id === t)?.total || 0;
  return {
    today: date,
    month,
    balance: sum("income") - sum("expense") - sum("save") + sum("unsave"),
    savings: sum("save") - sum("unsave"),
    transactions: plain(list),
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
    const saved = await Transaction.insertMany(r.entries);
    return { entries: plain(saved), source: r.source };
  }
  const amount = Number(b.amount);
  if (!TYPES.includes(b.type)) throw new Error("Invalid type");
  if (!(amount > 0) || amount > 1e10) throw new Error("Enter an amount");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || "")) throw new Error("Invalid date");
  return plain(await Transaction.create({ type: b.type, amount, category: String(b.category || "Other").slice(0, 40), note: String(b.note || "").slice(0, 300), date: b.date }));
});
