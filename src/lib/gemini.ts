// Google Gemini free tier (AI Studio key in GEMINI_API_KEY). Returns parsed JSON, or throws.
// "-latest" aliases follow Google's current Flash models; lite first because it answers fastest.
const MODELS = () => [...new Set([process.env.GEMINI_MODEL, "gemini-flash-lite-latest", "gemini-flash-latest"].filter(Boolean) as string[])];

export const aiReady = () => !!process.env.GEMINI_API_KEY;

export async function geminiJSON<T = any>(system: string, text: string, timeoutMs = 12_000): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("no key");
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 3000, responseMimeType: "application/json" },
  });
  let res: Response | null = null;
  for (const model of MODELS()) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => null);
    if (res && ![404, 500, 503].includes(res.status)) break;
  }
  if (!res?.ok) throw new Error(`Gemini ${res?.status ?? "no response"}`);
  const data = await res.json();
  const out = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "{}";
  return JSON.parse(out.replace(/^```(?:json)?|```$/g, "").trim());
}
