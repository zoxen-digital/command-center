import { addDays } from "./dates";

export type TxType = "income" | "expense" | "save" | "unsave";
export type Tx = { _id?: string; type: TxType; amount: number; category: string; note: string; date: string };

export const CATEGORIES: { name: string; words: string[] }[] = [
  { name: "Fuel", words: ["fuel", "petrol", "diesel", "cng", "tanki"] },
  { name: "Food", words: ["food", "khana", "khaana", "lunch", "dinner", "breakfast", "nashta", "chai", "tea", "coffee", "burger", "pizza", "restaurant", "hotel", "shawarma", "biryani", "snacks", "juice"] },
  { name: "Groceries", words: ["grocery", "groceries", "sabzi", "sabji", "ration", "doodh", "milk", "atta", "anday", "fruit", "phal"] },
  { name: "Bills", words: ["bill", "bijli", "electricity", "gas", "pani ka bill", "internet", "wifi", "net", "load", "recharge", "package", "mobile"] },
  { name: "Transport", words: ["rickshaw", "uber", "careem", "indrive", "bykea", "bus", "taxi", "fare", "kiraya gari", "parking", "toll", "metro"] },
  { name: "Rent", words: ["rent", "kiraya", "kiraaya"] },
  { name: "Shopping", words: ["shopping", "kapde", "kapray", "clothes", "shoes", "joote", "shirt", "jeans", "daraz", "amazon"] },
  { name: "Health", words: ["medicine", "dawai", "dawa", "doctor", "hospital", "clinic", "lab", "test", "pharmacy"] },
  { name: "Business", words: ["hosting", "domain", "server", "ads", "facebook ads", "software", "subscription", "office", "zoxen", "client", "freelance"] },
  { name: "Family", words: ["ammi", "abbu", "ghar", "family", "bhai", "behen", "gift", "eidi"] },
  { name: "Education", words: ["course", "fees", "fee", "book", "books", "kitab", "class", "tuition"] },
  { name: "Fun", words: ["movie", "game", "games", "outing", "cinema", "netflix", "trip", "ghoomna"] },
  { name: "Charity", words: ["sadqa", "sadka", "zakat", "khairat", "charity", "donation"] },
];
export const CATEGORY_NAMES = [...CATEGORIES.map((c) => c.name), "Salary", "Other"];

const INCOME = /\b(salary|tankhwa|tankha|income|received|receive|aaye|aayi|aaya|aae|aai|mile|mila|mili|milay|diye client|client ne|payment aa|profit|kamaye|kamai|earned|got)\b/i;
const SAVE = /\b(save|saved|saving|savings|bachat|bachaye|bachaya|bachae|jama)\b/i;
const UNSAVE = /\b(savings? se|saving se|bachat se|nikale|nikaale|withdraw)\b/i;

/**
 * "aaj 500rs fuel per lag gaye" -> expense 500, Fuel, today
 * "salary aayi 80k" -> income 80000 · "5000 save kiye" -> save · "savings se 2000 nikale" -> unsave
 */
export function parseMoney(input: string, today: string): Tx | null {
  const raw = input.trim();
  const s = ` ${raw.toLowerCase().replace(/,(?=\d{3})/g, "").replace(/(\d)([a-z₹])/g, "$1 $2")} `;
  const m = s.match(/(?:rs\.?|₹|pkr)?\s*(\d+(?:\.\d+)?)\s*(k|hazar|hazaar|thousand|lakh|lac|l)?\b\s*(?:rs\.?|rupay|rupees?|rupaye|pkr)?/i);
  if (!m) return null;
  let amount = Number(m[1]);
  const mult = (m[2] || "").toLowerCase();
  if (["k", "hazar", "hazaar", "thousand"].includes(mult)) amount *= 1000;
  if (["lakh", "lac", "l"].includes(mult)) amount *= 100000;
  if (!(amount > 0)) return null;

  let type: TxType = "expense";
  if (UNSAVE.test(s) && SAVE.test(s.replace(UNSAVE, " ")) || /\b(savings? se|bachat se)\b/i.test(s)) type = "unsave";
  else if (SAVE.test(s)) type = "save";
  else if (INCOME.test(s)) type = "income";

  let date = today;
  if (/\b(kal|yesterday)\b/i.test(s)) date = addDays(today, -1); // money talk is about the past
  if (/\b(parso|parson)\b/i.test(s)) date = addDays(today, -2);

  let category = type === "income" ? (/\b(salary|tankhwa|tankha)\b/i.test(s) ? "Salary" : "Other") : "Other";
  if (type === "expense") {
    for (const c of CATEGORIES) if (c.words.some((w) => new RegExp(`\\b${w}\\b`, "i").test(s))) { category = c.name; break; }
  }
  if (type === "save" || type === "unsave") category = "Savings";
  return { type, amount: Math.round(amount * 100) / 100, category, note: raw, date };
}

export const money = (n: number) => `Rs ${Math.round(n).toLocaleString("en-PK")}`;

export const TYPE_LABEL: Record<TxType, string> = { income: "Income", expense: "Spent", save: "Saved", unsave: "From savings" };
