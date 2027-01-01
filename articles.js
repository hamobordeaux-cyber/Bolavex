import { json, errorJson, handleOptions } from '../_lib/http.js';

// Firestore REST read endpoint for published articles (project: bolavex-dev).
const FIRESTORE_PROJECT = 'bolavex-dev';

export async function onRequestOptions() {
  return handleOptions();
}

function parseField(f) {
  if (!f) return null;
  if ('stringValue' in f) return f.stringValue;
  if ('integerValue' in f) return Number(f.integerValue);
  if ('booleanValue' in f) return f.booleanValue;
  if ('arrayValue' in f) return (f.arrayValue.values || []).map(parseField);
  return null;
}

export async function onRequestGet({ request }) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'fr';
    const base = `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT}/databases/(default)/documents/articles`;
    const res = await fetch(id ? `${base}/${encodeURIComponent(id)}` : base);
    if (!res.ok) {
      return json({ data: id ? null : [], updatedAt: new Date().toISOString(), stale: true }, { maxAge: 60 });
    }
    const payload = await res.json();
    const mapDoc = (doc) => {
      const f = doc.fields || {};
      const parts = (doc.name || '').split('/');
      return {
        id: parts[parts.length - 1],
        lang: parseField(f.lang) || 'fr',
        title: parseField(f.title) || '',
        body: parseField(f.body) || '',
        status: parseField(f.status) || 'draft',
        tags: parseField(f.tags) || [],
        published_at: parseField(f.published_at) || doc.updateTime,
      };
    };
    if (id) {
      const item = payload && payload.fields ? mapDoc(payload) : null;
      return json({ data: item && item.status === 'published' ? item : null, updatedAt: new Date().toISOString() }, { maxAge: 60 });
    }
    const docs = (payload.documents || []).map(mapDoc).filter((a) => a.status === 'published' && a.lang === lang);
    return json({ data: docs, updatedAt: new Date().toISOString(), stale: false }, { maxAge: 60 });
  } catch (err) {
    return errorJson('Failed to fetch articles', 502, err.message);
  }
}
