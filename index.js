// Automated BolaVex News & Editorial Worker (NO admin page required).
// Runs on a Cron schedule (every 6 hours):
// 1. Queries football-data.org free tier for top scorers / teams context.
// 2. Calls Gemini with Google Search grounding to find fresh real football news
//    about clubs & players (NOT match reports).
// 3. Generates original FR & EN articles + structured cover-image metadata/prompt.
// 4. Saves automatically to Firestore (bolavex-dev/articles).

const GEMINI_MODEL = 'gemini-2.5-flash';
const FIRESTORE_PROJECT = 'bolavex-dev';
const DEFAULT_COMPETITIONS = ['PL', 'PD', 'CL', 'FL1', 'SA', 'BL1'];

function parseJsonBlock(text) {
  const cleaned = (text || '').trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

async function fetchTopContext(env) {
  if (!env.FOOTBALL_DATA_TOKEN) return '';
  const code = DEFAULT_COMPETITIONS[Math.floor(Date.now() / (6 * 3600 * 1000)) % DEFAULT_COMPETITIONS.length];
  try {
    const res = await fetch(`https://api.football-data.org/v4/competitions/${code}/scorers?limit=5`, {
      headers: { 'X-Auth-Token': env.FOOTBALL_DATA_TOKEN, accept: 'application/json' },
    });
    if (!res.ok) return '';
    const data = await res.json();
    const lines = (data.scorers || []).map((s) => `${s.player?.name} (${s.team?.name}): ${s.goals ?? 0} goals`);
    return `Competition ${code} top scorers:\n${lines.join('\n')}`;
  } catch {
    return '';
  }
}

async function generateGroundedArticle(env, lang, context) {
  const prompt = lang === 'en'
    ? [
        'Use Google Search to find ONE fresh, verified football news story or trending topic about a major European/world club or star player (NOT a match report).',
        'Write an exclusive editorial article in English grounded strictly in verified search results.',
        'Include a descriptive image_prompt (safe editorial illustration style, no copyrighted logos/watermarks) and source_urls array.',
        'Return JSON ONLY with keys: "title", "excerpt", "body", "tags", "topic" ("player"|"team"|"news"), "image_prompt", "source_urls".',
        context ? `\nOptional stats context:\n${context}` : '',
      ].join('\n')
    : [
        'Utilise la recherche Google pour trouver UNE actualité football récente et vérifiée sur un grand club européen/mondial ou un joueur vedette (PAS un résumé de match).',
        'Rédige un article éditorial exclusif en français strictement basé sur les résultats vérifiés.',
        'Inclus un champ "image_prompt" (style illustration éditoriale sportive, sans logos protégés) et "source_urls".',
        'Retourne UNIQUEMENT un JSON valide avec les clés : "title", "excerpt", "body", "tags", "topic" ("player"|"team"|"news"), "image_prompt", "source_urls".',
        context ? `\nContexte stats optionnel :\n${context}` : '',
      ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 1000,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini error ${res.status}: ${errText.slice(0, 200)}`);
  }

  const payload = await res.json();
  const raw = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const groundingChunks = payload?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const groundedUrls = groundingChunks.map((c) => c?.web?.uri).filter(Boolean);
  const parsed = parseJsonBlock(raw);
  if (!parsed || !parsed.title || !parsed.body) return null;

  return {
    lang,
    topic: ['player', 'team', 'news'].includes(parsed.topic) ? parsed.topic : 'news',
    title: String(parsed.title),
    excerpt: String(parsed.excerpt || ''),
    body: String(parsed.body),
    tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 4).map(String) : ['Exclusive'],
    image_prompt: String(parsed.image_prompt || ''),
    source_urls: Array.isArray(parsed.source_urls) && parsed.source_urls.length ? parsed.source_urls.map(String) : groundedUrls.slice(0, 5),
    status: 'published',
    published_at: new Date().toISOString(),
  };
}

async function saveArticleToFirestore(env, article) {
  if (!env.FIRESTORE_ADMIN_TOKEN) return false;
  const fsUrl = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT}/databases/(default)/documents/articles`;
  const res = await fetch(fsUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${env.FIRESTORE_ADMIN_TOKEN}`,
    },
    body: JSON.stringify({
      fields: {
        lang: { stringValue: article.lang },
        topic: { stringValue: article.topic },
        title: { stringValue: article.title },
        excerpt: { stringValue: article.excerpt },
        body: { stringValue: article.body },
        image_prompt: { stringValue: article.image_prompt },
        status: { stringValue: article.status },
        published_at: { stringValue: article.published_at },
        tags: { arrayValue: { values: article.tags.map((t) => ({ stringValue: t })) } },
        source_urls: { arrayValue: { values: article.source_urls.map((u) => ({ stringValue: u })) } },
      },
    }),
  });
  return res.ok;
}

export default {
  async scheduled(event, env) {
    if (!env.GEMINI_API_KEY) return;
    const context = await fetchTopContext(env);
    for (const lang of ['fr', 'en']) {
      try {
        const article = await generateGroundedArticle(env, lang, context);
        if (article) await saveArticleToFirestore(env, article);
      } catch (err) {
        console.error('auto-news failed', lang, err);
      }
    }
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, worker: 'bolavex-auto-news' }), {
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('BolaVex Auto-News Worker (runs on Cron every 6 hours)', { status: 200 });
  },
};
