export async function reviewMetadata(item, options = {}) {
  const apiKey = String(options.apiKey || "").trim();
  const baseUrl = String(options.baseUrl || "").replace(/\/$/, "");
  const model = String(options.model || "").trim();
  if (!apiKey || !baseUrl || !model) return null;
  const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : baseUrl + "/chat/completions";
  const prompt = {
    task: "Review source metadata for a professional short-form video production workflow. Do not claim to have watched the video. Judge only the supplied text. Return JSON only.",
    fields: {
      score: "integer 0-100",
      reason: "short evidence-based explanation",
      hook: "short factual opening hook or empty",
      title: "clear platform-neutral title, max 100 characters",
      description: "concise factual description, no invented claims",
      tags: "array of up to 8 relevant short tags",
      needsHumanReview: "boolean"
    },
    source: {
      title: String(item.title || "").slice(0, 300),
      description: String(item.description || "").slice(0, 3000),
      creator: String(item.creator_name || "").slice(0, 150),
      provider: String(item.provider || "").slice(0, 50),
      durationSeconds: Number(item.duration_seconds || 0)
    }
  };
  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "You are a conservative short-form editorial analyst. Never invent events, quotes, identities, permissions, or video details." },
        { role: "user", content: JSON.stringify(prompt) }
      ]
    }),
    signal: AbortSignal.timeout(45000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("AI review provider returned HTTP " + response.status + ".");
  const raw = data.choices?.[0]?.message?.content;
  if (!raw) throw new Error("AI review returned no content.");
  let parsed;
  try { parsed = JSON.parse(String(raw).replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/, "").trim()); }
  catch { throw new Error("AI review response was not valid JSON."); }
  const score = Number(parsed.score);
  return {
    score: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0,
    reason: String(parsed.reason || "").slice(0, 800),
    hook: String(parsed.hook || "").slice(0, 180),
    title: String(parsed.title || "").slice(0, 100),
    description: String(parsed.description || "").slice(0, 3000),
    tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 8).map(x => String(x).slice(0, 40)) : [],
    needsHumanReview: parsed.needsHumanReview !== false,
    analysisMode: "metadata_only"
  };
}
