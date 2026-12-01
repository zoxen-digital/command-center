import { CATEGORY_NAMES, parseMoney, type Tx } from "./money";
import { addDays } from "./dates";

const TYPES = ["income", "expense", "save", "unsave"];
// "-latest" aliases follow Google's current Flash models; lite first because it answers in a second or two.
const MODELS = () => [...new Set([process.env.GEMINI_MODEL, "gemini-flash-lite-latest", "gemini-flash-latest"].filter(Boolean) as string[])];

/** Keep only well-formed entries; the model's output is never trusted as-is. */
export function clean(list: any[], today: string, raw: string): Tx[] {
  const out: Tx[] = [];
  for (const e of Array.isArray(list) ? list.slice(0, 10) : []) {
    const amount = Math.round(Number(e?.amount) * 100) / 100;
    if (!TYPES.includes(e?.type) || !(amount > 0) || amount > 1e10) continue;
    const planned = e?.planned === true;
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(e?.date || "");
    // Plans may be in the future (or have no date yet); records are today or earlier.
    const date = planned ? (ok && e.date >= today && e.date <= addDays(today, 366) ? e.date : "") : ok && e.date <= today && e.date >= addDays(today, -366) ? e.date : today;
    const category = e.type === "save" || e.type === "unsave" ? "Savings" : CATEGORY_NAMES.includes(e?.category) ? e.category : "Other";
    out.push({ type: e.type, amount, category, date, note: String(e?.note || raw).slice(0, 300), ...(planned ? { planned: true } : {}) });
  }
  return out;
}

function prompt(today: string) {
  return `You turn a short personal-finance message (English, Urdu/Hindi in Roman script, or mixed) into ledger entries for a user in Pakistan. Currency is PKR. Today is ${today}.
Return JSON: {"entries":[{"type":"income|expense|save|unsave","amount":number,"category":string,"date":"YYYY-MM-DD or empty","note":string,"planned":boolean}]}
- planned=true when the money has NOT moved yet and is a future plan or obligation ("lagane hain", "dene hain", "will pay", "next week"). For planned, date is the day it is due (future, or today), or "" if no day was said. "15 tarikh" means the 15th of this month (next month if it has passed).
- expense: money spent or given away. income: money received (salary, client payment, gift received). save: moved into savings. unsave: taken out of savings.
- Trading, stocks, crypto, forex, gold, committee/BC: type "expense" with category "Investment" (never "save").
- category, one of: ${CATEGORY_NAMES.join(", ")}. Use "Savings" for save/unsave.
- amounts: "2k"=2000, "1.5 lakh"=150000. Split a message with several amounts into several entries.
- For things already done: "kal" means yesterday, "parso" two days ago, no date said: today. For plans: "kal" means tomorrow.
- A number followed by "tarikh"/"th"/"date" is a day of the month, not an amount. "15 ke" with no unit next to a plan usually means 15,000 only if "k"/"hazar" is said; otherwise keep the number as given.
- note: short English description of that one entry.
- If there is no amount at all, return {"entries":[]}. Never invent amounts.`;
}

/**
 * Message -> entries. Uses Gemini's free tier when GEMINI_API_KEY is set,
 * and falls back to the built-in parser when there is no key or the call fails.
 */
export async function understand(text: string, today: string): Promise<{ entries: Tx[]; source: "ai" | "rules"; reason?: string }> {
  const rules = () => {
    const p = parseMoney(text, today);
    return p ? [p] : [];
  };
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { entries: rules(), source: "rules", reason: "no key" };
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: prompt(today) }] },
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 2000, responseMimeType: "application/json" },
  });
  try {
    let res: Response | null = null;
    for (const model of MODELS()) {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body,
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (res && ![404, 500, 503].includes(res.status)) break;
    }
    if (!res?.ok) throw new Error(`Gemini ${res?.status ?? "no response"}`);
    const data = await res.json();
    const out = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "{}";
    const entries = clean(JSON.parse(out.replace(/^```(?:json)?|```$/g, "").trim()).entries, today, text);
    return entries.length ? { entries, source: "ai" } : { entries: rules(), source: "rules", reason: "ai found nothing" };
  } catch (e) {
    console.error("[money-ai]", (e as Error).message);
    return { entries: rules(), source: "rules", reason: (e as Error).message };
  }
}
