"use client";
import { useEffect, useRef, useState } from "react";
import { useApi, api } from "@/lib/client";
import { fmtDate, parseYmd, ymd } from "@/lib/dates";
import { parseMoney, money, CATEGORY_NAMES, TYPE_LABEL, type Planned, type Tx, type TxType } from "@/lib/money";
import { Modal, SetupError, Empty } from "@/components/ui";
import { useApp } from "@/components/Providers";
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Check, ChevronLeft, ChevronRight, PiggyBank, Send, Target, Trash2, Wallet, Pencil } from "lucide-react";

type Data = { today: string; month: string; balance: number; savings: number; transactions: (Tx & { _id: string })[]; budgets: { category: string; limit: number }[]; saveTarget: number; planned: Planned[] };

const TYPE_COLOR: Record<TxType, string> = { income: "#10b981", expense: "#e5484d", save: "#6c3bf5", unsave: "#f59e0b" };

export default function MoneyPage() {
  const [month, setMonth] = useState<string | null>(null);
  const { data, error, reload } = useApi<Data>(`/api/money${month ? `?month=${month}` : ""}`);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [manual, setManual] = useState<Tx | null>(null);
  const { toast } = useApp();
  const input = useRef<HTMLInputElement>(null);

  if (error) return <SetupError error={error} />;
  if (!data) return <div className="card h-72 animate-pulse" />;

  const m = data.month;
  const first = parseYmd(`${m}-01`);
  const shift = (n: number) => setMonth(ymd(new Date(first.getFullYear(), first.getMonth() + n, 1)).slice(0, 7));
  const tx = data.transactions;
  const sum = (t: TxType) => tx.filter((x) => x.type === t).reduce((n, x) => n + x.amount, 0);
  const spent = sum("expense");
  const income = sum("income");
  const saved = sum("save") - sum("unsave");
  const byCat = new Map<string, number>();
  for (const x of tx) if (x.type === "expense") byCat.set(x.category, (byCat.get(x.category) || 0) + x.amount);
  const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
  const budgetTotal = data.budgets.reduce((n, b) => n + b.limit, 0);
  const preview = text.trim() ? parseMoney(text, data.today) : null;

  async function add(t: Tx) {
    setBusy(true);
    try {
      await api("/api/money", "POST", { action: "add", ...t });
      toast(`${TYPE_LABEL[t.type]}: ${money(t.amount)}${t.type === "expense" ? ` · ${t.category}` : ""}`);
      setText("");
      input.current?.focus();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  // Enter: the server (free AI, or the built-in parser as backup) reads the message and adds the entries.
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api<{ entries: Tx[]; source: string }>("/api/money", "POST", { action: "chat", text });
      toast(r.entries.map((t) => `${t.planned ? `Planned${t.date ? ` ${fmtDate(t.date, { day: "numeric", month: "short" })}` : ""}:` : TYPE_LABEL[t.type]} ${money(t.amount)}${t.type === "expense" ? ` ${t.category}` : ""}`).join(" · "));
      setText("");
      input.current?.focus();
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    if (!confirm("Delete this entry?")) return;
    try {
      await api("/api/money", "POST", { action: "delete", id });
    } catch (e) {
      toast((e as Error).message, "err");
      reload();
    }
  }

  // Group the month's entries by day
  const days: [string, typeof tx][] = [];
  for (const x of tx) {
    const last = days[days.length - 1];
    if (last && last[0] === x.date) last[1].push(x);
    else days.push([x.date, [x]]);
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-heading">Money</h1>
          <p className="text-sm text-muted">Type it like a message. It goes in the list by itself.</p>
        </div>
        <button className="btn btn-outline" onClick={() => setPlanOpen(true)}><Target size={16} /> Budget & savings plan</button>
      </div>

      {/* Chat-style entry */}
      <form onSubmit={submit} className="card p-4 sticky top-[7.5rem] sm:top-20 z-20">
        <div className="flex gap-2">
          <input ref={input} className="input !h-12 !rounded-full !text-base" placeholder="aaj 500 fuel par lag gaye · salary aayi 80k · 5000 save kiye"
            value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn btn-primary !h-12 !w-12 !px-0 shrink-0" disabled={busy || !text.trim()} aria-label="Add">{busy ? <span className="size-4 rounded-full border-2 border-white/40 border-t-white animate-spin" /> : <Send size={18} />}</button>
        </div>
        {preview ? (
          <div className="flex flex-wrap items-center gap-2 mt-3 text-sm">
            <span className="chip" style={{ color: TYPE_COLOR[preview.type], background: `${TYPE_COLOR[preview.type]}18` }}>{preview.planned ? "Planned" : TYPE_LABEL[preview.type]}</span>
            <b>{money(preview.amount)}</b>
            {preview.type === "expense" || preview.type === "income" ? <span className="chip">{preview.category}</span> : null}
            <span className="chip">{!preview.date ? "No date" : preview.date === data.today ? "Today" : fmtDate(preview.date)}</span>
            <span className="text-xs text-muted ml-auto">Quick guess · Enter to add</span>
            <button type="button" className="text-xs text-muted hover:text-fg underline" onClick={() => setManual(preview)}>Change</button>
          </div>
        ) : text.trim() ? <p className="text-xs text-muted mt-3">Enter dabao, AI samajh lega.</p> : (
          <div className="flex flex-wrap gap-2 mt-3">
            {["500 fuel", "salary aayi 80k", "5000 save kiye", "15 tarikh ko 15k trading mein lagane hain"].map((s) => <button type="button" key={s} className="chip hover:text-fg" onClick={() => setText(s)}>{s}</button>)}
          </div>
        )}
      </form>

      {/* Totals */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat icon={<Wallet size={20} />} color="#2639e8" label="In hand" value={money(data.balance)} sub="all time balance" />
        <Stat icon={<PiggyBank size={20} />} color="#6c3bf5" label="Savings" value={money(data.savings)} sub={data.saveTarget ? `this month ${money(saved)} / ${money(data.saveTarget)}` : `this month ${money(saved)}`} />
        <Stat icon={<ArrowDownLeft size={20} />} color="#10b981" label="Income" value={money(income)} sub="this month" />
        <Stat icon={<ArrowUpRight size={20} />} color="#e5484d" label="Spent" value={money(spent)} sub={budgetTotal ? `of ${money(budgetTotal)} budget` : "this month"} />
      </div>

      <Upcoming items={data.planned} today={data.today} balance={data.balance} />

      <div className="flex items-center justify-between">
        <button className="btn btn-ghost !w-10 !px-0" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft size={18} /></button>
        <h2 className="font-bold text-heading">{first.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2>
        <button className="btn btn-ghost !w-10 !px-0" onClick={() => shift(1)} aria-label="Next month" disabled={m >= data.today.slice(0, 7)}><ChevronRight size={18} /></button>
      </div>

      <div className="grid lg:grid-cols-5 gap-6">
        {/* Entries */}
        <section className="card p-5 lg:col-span-3">
          <h2 className="font-bold text-heading mb-3">Entries</h2>
          {tx.length === 0 && <Empty text="Is mahine koi entry nahi. Upar likh kar shuru karo." />}
          {days.map(([d, list]) => (
            <div key={d} className="mb-4 last:mb-0">
              <div className="text-[11px] font-bold uppercase tracking-wide text-muted px-1 mb-1">{d === data.today ? "Today" : fmtDate(d, { weekday: "long", day: "numeric", month: "short" })}</div>
              {list.map((x) => (
                <div key={x._id} className="group flex items-center gap-3 px-2 py-2.5 rounded-2xl hover:bg-surface-2">
                  <span className="size-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${TYPE_COLOR[x.type]}18`, color: TYPE_COLOR[x.type] }}>
                    {x.type === "income" ? <ArrowDownLeft size={16} /> : x.type === "expense" ? <ArrowUpRight size={16} /> : <PiggyBank size={16} />}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold">{x.type === "expense" ? x.category : TYPE_LABEL[x.type]}{x.type === "income" && x.category !== "Other" ? ` · ${x.category}` : ""}</div>
                    <div className="selectable text-xs text-muted truncate">{x.note}</div>
                  </div>
                  <div className="font-display font-bold text-sm whitespace-nowrap" style={{ color: TYPE_COLOR[x.type] }}>{x.type === "income" || x.type === "unsave" ? "+" : "−"}{money(x.amount)}</div>
                  <button onClick={() => remove(x._id)} className="lg:opacity-0 lg:group-hover:opacity-100 text-muted hover:text-red-500 p-1" aria-label="Delete entry"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          ))}
        </section>

        <div className="lg:col-span-2 space-y-6">
          {/* Budget use */}
          <section className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-heading">Where it went</h2>
              <button className="text-xs text-muted hover:text-fg flex items-center gap-1" onClick={() => setPlanOpen(true)}><Pencil size={12} /> Budgets</button>
            </div>
            {cats.length === 0 && data.budgets.length === 0 && <p className="text-sm text-muted">Kharche add karo, yahan category wise dikhega.</p>}
            <div className="space-y-3">
              {[...new Set([...data.budgets.map((b) => b.category), ...cats.map((c) => c[0])])].map((c) => {
                const used = byCat.get(c) || 0;
                const limit = data.budgets.find((b) => b.category === c)?.limit;
                const over = limit !== undefined && used > limit;
                const pct = limit ? Math.min(100, (used / limit) * 100) : spent ? (used / spent) * 100 : 0;
                return (
                  <div key={c}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-medium">{c}</span>
                      <span className={over ? "text-red-500 font-semibold" : "text-muted"}>{money(used)}{limit ? ` / ${money(limit)}` : ""}</span>
                    </div>
                    <div className="h-2 rounded-full bg-surface-2 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: over ? "#e5484d" : limit && pct > 80 ? "#f59e0b" : "#2639e8" }} /></div>
                    {limit !== undefined && <div className="text-[11px] text-muted mt-0.5">{over ? `${money(used - limit)} over budget` : `${money(limit - used)} left`}</div>}
                  </div>
                );
              })}
            </div>
          </section>

          {data.saveTarget > 0 && (
            <section className="card p-5">
              <h2 className="font-bold text-heading mb-2 flex items-center gap-2"><PiggyBank size={16} className="text-[#6c3bf5]" /> Savings goal</h2>
              <div className="flex justify-between text-sm mb-1"><span>{money(Math.max(0, saved))} saved</span><span className="text-muted">goal {money(data.saveTarget)}</span></div>
              <div className="h-3 rounded-full bg-surface-2 overflow-hidden"><div className="h-full rounded-full bg-[#6c3bf5]" style={{ width: `${Math.min(100, (Math.max(0, saved) / data.saveTarget) * 100)}%` }} /></div>
              <p className="text-xs text-muted mt-2">{saved >= data.saveTarget ? "Goal reached this month 🎉" : `${money(data.saveTarget - Math.max(0, saved))} more to save this month.`}</p>
            </section>
          )}
        </div>
      </div>

      <PlanModal open={planOpen} data={data} onClose={() => setPlanOpen(false)} />
      <EntryModal value={manual} onClose={() => setManual(null)} onSave={(t) => { setManual(null); add(t); }} />
    </div>
  );
}

function Stat({ icon, color, label, value, sub }: { icon: React.ReactNode; color: string; label: string; value: string; sub: string }) {
  return (
    <div className="card p-5">
      <div className="size-10 rounded-2xl flex items-center justify-center text-white mb-3" style={{ background: color }}>{icon}</div>
      <div className="text-xl sm:text-2xl font-display font-extrabold text-heading leading-tight break-words">{value}</div>
      <div className="text-sm font-semibold mt-1">{label}</div>
      <div className="text-xs text-muted">{sub}</div>
    </div>
  );
}

function EntryModal({ value, onClose, onSave }: { value: Tx | null; onClose: () => void; onSave: (t: Tx) => void }) {
  const [f, setF] = useState<Tx | null>(null);
  useEffect(() => setF(value), [value]);
  if (!f) return null;
  const set = (k: keyof Tx, v: unknown) => setF((x) => (x ? { ...x, [k]: v } : x));
  return (
    <Modal open={!!value} onClose={onClose} title="Entry">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ ...f, amount: Number(f.amount) }); }}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="mt">Type</label>
            <select id="mt" className="input" value={f.type} onChange={(e) => set("type", e.target.value)}>
              {(Object.keys(TYPE_LABEL) as TxType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </select>
          </div>
          <div><label className="label" htmlFor="ma">Amount (Rs)</label><input id="ma" type="number" min="0" step="any" className="input" value={f.amount} onChange={(e) => set("amount", e.target.value)} /></div>
          <div><label className="label" htmlFor="mc">Category</label>
            <select id="mc" className="input" value={f.category} onChange={(e) => set("category", e.target.value)}>
              {[...new Set([f.category, ...CATEGORY_NAMES])].map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div><label className="label" htmlFor="md">Date</label><input id="md" type="date" className="input" value={f.date} onChange={(e) => set("date", e.target.value)} /></div>
        </div>
        <div><label className="label" htmlFor="mn">Note</label><input id="mn" className="input" value={f.note} onChange={(e) => set("note", e.target.value)} /></div>
        <div className="flex justify-end gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary">Add</button></div>
      </form>
    </Modal>
  );
}

function PlanModal({ open, data, onClose }: { open: boolean; data: Data; onClose: () => void }) {
  const [rows, setRows] = useState<Record<string, string>>({});
  const [save, setSave] = useState("");
  const { toast } = useApp();
  useEffect(() => {
    if (!open) return;
    setRows(Object.fromEntries(data.budgets.map((b) => [b.category, String(b.limit)])));
    setSave(data.saveTarget ? String(data.saveTarget) : "");
  }, [open, data]);
  const cats = CATEGORY_NAMES.filter((c) => c !== "Salary");
  const total = Object.values(rows).reduce((n, v) => n + (Number(v) || 0), 0) + (Number(save) || 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("/api/money", "POST", { action: "plan", saveTarget: Number(save) || 0, budgets: Object.entries(rows).map(([category, limit]) => ({ category, limit: Number(limit) })) });
      toast("Plan saved");
      onClose();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Monthly plan" wide>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-muted">Har mahine kis cheez par kitna kharch karna hai aur kitna bachana hai. Khaali chhodo to wo category bina limit ke rahegi.</p>
        <div>
          <label className="label" htmlFor="sv">Save every month (Rs)</label>
          <input id="sv" type="number" min="0" className="input" value={save} onChange={(e) => setSave(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {cats.map((c) => (
            <div key={c}><label className="label" htmlFor={`b-${c}`}>{c}</label>
              <input id={`b-${c}`} type="number" min="0" className="input" placeholder="No limit" value={rows[c] || ""} onChange={(e) => setRows((r) => ({ ...r, [c]: e.target.value }))} />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between pt-2">
          <span className="text-sm text-muted">Total plan: <b className="text-fg">{money(total)}</b> / month</span>
          <div className="flex gap-2"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary">Save plan</button></div>
        </div>
      </form>
    </Modal>
  );
}

function Upcoming({ items, today, balance }: { items: Planned[]; today: string; balance: number }) {
  const [edit, setEdit] = useState<Planned | null>(null);
  const { toast } = useApp();
  if (!items.length) return null;
  const out = items.filter((p) => p.type === "expense" || p.type === "save").reduce((n, p) => n + p.amount, 0);
  const inc = items.filter((p) => p.type === "income").reduce((n, p) => n + p.amount, 0);

  async function act(body: Record<string, unknown>, msg: string) {
    try {
      await api("/api/money", "POST", body);
      toast(msg);
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="font-bold text-heading flex items-center gap-2"><CalendarClock size={18} className="text-amber-500" /> Upcoming</h2>
        <span className="text-xs text-muted">After these: <b className={balance - out + inc < 0 ? "text-red-500" : "text-fg"}>{money(balance - out + inc)}</b> in hand</span>
      </div>
      <div className="space-y-1">
        {items.map((p) => {
          const late = p.date && p.date < today;
          const due = p.date === today;
          return (
            <div key={p._id} className={`flex items-center gap-3 px-2 py-2.5 rounded-2xl ${late ? "bg-red-500/5" : due ? "bg-amber-500/10" : "hover:bg-surface-2"}`}>
              <button onClick={() => setEdit(p)} className="flex-1 min-w-0 text-left">
                <div className="text-sm font-semibold">{p.category} · {money(p.amount)}</div>
                <div className="text-xs text-muted truncate">
                  <span className={late ? "text-red-500 font-semibold" : due ? "text-amber-600 font-semibold" : ""}>{!p.date ? "No date" : late ? `Overdue · ${fmtDate(p.date)}` : due ? "Today" : fmtDate(p.date, { weekday: "short", day: "numeric", month: "short" })}</span> · {p.note}
                </div>
              </button>
              <button className="btn btn-sm text-white bg-emerald-500 hover:bg-emerald-600" onClick={() => act({ action: "planDone", id: p._id }, `Recorded: ${money(p.amount)} ${p.category}`)}><Check size={14} strokeWidth={3} /> Done</button>
            </div>
          );
        })}
      </div>
      <PlanEdit value={edit} onClose={() => setEdit(null)} onSave={(b, msg) => { setEdit(null); act(b, msg); }} />
    </section>
  );
}

function PlanEdit({ value, onClose, onSave }: { value: Planned | null; onClose: () => void; onSave: (b: Record<string, unknown>, msg: string) => void }) {
  const [f, setF] = useState({ amount: "", date: "", note: "", category: "Other" });
  useEffect(() => { if (value) setF({ amount: String(value.amount), date: value.date || "", note: value.note, category: value.category }); }, [value]);
  if (!value) return null;
  return (
    <Modal open onClose={onClose} title="Planned money">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ action: "planUpdate", id: value._id, amount: Number(f.amount), date: f.date, note: f.note, category: f.category }, "Plan saved"); }}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="pa">Amount (Rs)</label><input id="pa" type="number" min="0" step="any" className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
          <div><label className="label" htmlFor="pd">Date (reminder)</label><input id="pd" type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
          <div className="col-span-2"><label className="label" htmlFor="pc">Category</label>
            <select id="pc" className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{[...new Set([f.category, ...CATEGORY_NAMES])].map((c) => <option key={c}>{c}</option>)}</select>
          </div>
        </div>
        <div><label className="label" htmlFor="pn">Note</label><input id="pn" className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-danger !px-3" aria-label="Delete plan" onClick={() => confirm("Delete this plan?") && onSave({ action: "planDelete", id: value._id }, "Plan removed")}><Trash2 size={16} /></button>
          <div className="flex-1" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}
