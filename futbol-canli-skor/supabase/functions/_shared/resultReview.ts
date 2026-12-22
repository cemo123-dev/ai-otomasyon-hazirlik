import { generateJson } from "./gemini.ts";
import { admin, json } from "./supabaseAdmin.ts";

export async function resultReview(attempt: string, model: string) {
  const table = admin.from("result_reviews");
  const { data, error } = await table.update({ status: "working" }).eq(
    "attempt",
    attempt,
  )
    .eq("status", "queued").select("facts").maybeSingle();
  if (error) return json({ error: "claim" }, 500);
  if (!data) return json({ ignored: true });
  try {
    const { home, away } = data.facts;
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) throw Error("config");
    const { data: out } = await generateJson<
      { question: string; advice: string }
    >({
      apiKey,
      model,
      maxOutputTokens: 300,
      system:
        "Türkçe futbol antrenörüsün. Tek gerçek veri skordur. Sadece gelecek maç için varsayımsal bir çalışma öner. question alanı 'Bir sonraki maçta' ile başlasın, soru işaretiyle bitsin. advice alanı 'Eğer' ile başlasın ve varsayımsal bir rakibe karşı somut bir hamle anlatsın. Geçmiş maça dair hiçbir taktik, olay, sebep veya devamlılık ima etme. Aynı, yine, tekrar, sürdürmek, devam etmek ifadeleri yasak. Takımlara ev sahibi veya deplasman de. Sayı, oyuncu, diziliş, bahis, başlık yok.",
      input: JSON.stringify({ ev: home, deplasman: away }),
      schema: {
        type: "object",
        properties: {
          question: { type: "string" },
          advice: { type: "string" },
        },
        required: ["question", "advice"],
      },
    });
    if (
      typeof out.question !== "string" || typeof out.advice !== "string" ||
      !out.question.trim().endsWith("?") || !out.advice.trim()
    ) throw Error("format");
    const review = out.question.trim() + " " + out.advice.trim();
    if (
      !/^Bir sonraki maçta /iu.test(out.question.trim()) ||
      !/^Eğer /iu.test(out.advice.trim()) ||
      /aynı|yine|tekrar|sürdür|devam|bu maçta|geçen maç/iu.test(review)
    ) {
      throw Error("unsupported inference");
    }
    if (review.length > 600 || /[0-9%]|https?:|xg\b|bahis/iu.test(review)) {
      throw Error("invalid");
    }
    const saved = await admin.from("result_reviews").update({
      status: "done",
      review,
    }).eq("attempt", attempt).eq("status", "working");
    if (saved.error) throw Error("save");
    return json({ ok: true });
  } catch {
    await admin.from("result_reviews").update({ status: "failed" }).eq(
      "attempt",
      attempt,
    ).eq("status", "working");
    return json({ ok: false });
  }
}
