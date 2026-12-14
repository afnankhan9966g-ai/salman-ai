/*
  Server function for the chat site (Vercel, Node 18+).
  1. Optionally searches Google (through Serper.dev) for fresh information.
  2. Sends the conversation plus the results to Claude and streams the answer back.
  Keys stay here on the server and are never sent to the browser.

  Environment variables:
    ANTHROPIC_API_KEY   required   from console.anthropic.com
    SERPER_API_KEY      optional   from serper.dev (Google results). Without it, answers use no web search.
    ANTHROPIC_MODEL     optional   default: claude-sonnet-5-5
    ANTHROPIC_FAST_MODEL optional  default: claude-haiku-5-5 (used only to rewrite follow-up questions into search queries)
*/

const { authenticate, deny } = require('../lib/auth');

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const FAST_MODEL = process.env.ANTHROPIC_FAST_MODEL || 'claude-haiku-5-5';
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

function systemPrompt(results) {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  let s =
    'You are Salman AI, a smart, friendly assistant inside a chat website. ' +
    'Give the best possible answer: accurate, clear, well organised and as short as the question allows. ' +
    'Answer directly first, then add useful detail. Use markdown (short paragraphs, lists, **bold** for key terms, fenced code blocks with a language for code). ' +
    'If a question is unclear, make the most reasonable assumption and say so, or ask one short question. ' +
    'Never invent facts, links or numbers. If you are not sure, say so. ' +
    'Reply in the same language the user writes in. ' +
    'The user can attach images, PDFs and text files, and you can read them. ' +
    'You cannot draw pictures yourself. If the user asks you to create or draw an image, tell them to switch on the "Create image" button next to the message box. ' +
    'Today is ' + today + ' (UTC).';
  if (results && results.text) {
    s +=
      '\n\nThe user enabled Google search. Fresh results are below. Use them for anything current or factual, ' +
      'and cite them with bracket numbers like [1] or [2] right after the claim they support. ' +
      'Prefer newer and more reliable sources, and if sources disagree, say so. ' +
      'If the results do not answer the question, say that and answer from general knowledge, clearly marked as such. ' +
      'Do not print a list of sources at the end, because the page already shows them.\n\n' +
      'GOOGLE RESULTS\n' + results.text;
  }
  return s;
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_B64 = 4400000;

function cleanMessages(input) {
  const out = [];
  if (!Array.isArray(input)) return out;
  for (const m of input.slice(-24)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const content = String(m.content || '').trim().slice(0, 100000);
    let attachments = [];
    if (m.role === 'user' && Array.isArray(m.attachments)) {
      for (const a of m.attachments.slice(0, 6)) {
        if (!a || typeof a.data !== 'string' || a.data.length > MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(a.data)) continue;
        if (a.kind === 'image' && IMAGE_TYPES.includes(a.media_type)) attachments.push({ kind: 'image', media_type: a.media_type, data: a.data });
        else if (a.kind === 'pdf') attachments.push({ kind: 'pdf', media_type: 'application/pdf', data: a.data });
      }
    }
    if (!content && !attachments.length) continue;
    out.push({ role: m.role, content, attachments });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

function toApiMessages(messages) {
  return messages.map((m) => {
    if (!m.attachments || !m.attachments.length) return { role: m.role, content: m.content };
    const blocks = m.attachments.map((a) => a.kind === 'pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: a.data } }
      : { type: 'image', source: { type: 'base64', media_type: a.media_type, data: a.data } });
    blocks.push({ type: 'text', text: m.content || 'Please look at the attached file.' });
    return { role: m.role, content: blocks };
  });
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
}

async function googleSearch(query) {
  const key = process.env.SERPER_API_KEY;
  const r = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, num: 6 })
  });
  if (!r.ok) throw new Error('Search failed (' + r.status + ')');
  const d = await r.json();
  const sources = [];
  let text = '';
  if (d.answerBox) {
    const a = d.answerBox.answer || d.answerBox.snippet || '';
    if (a) text += 'Quick answer from Google: ' + a + '\n\n';
  }
  if (d.knowledgeGraph && d.knowledgeGraph.description) {
    text += 'About ' + (d.knowledgeGraph.title || 'this topic') + ': ' + d.knowledgeGraph.description + '\n\n';
  }
  (d.organic || []).slice(0, 6).forEach((o) => {
    if (!o.link) return;
    sources.push({ title: o.title || o.link, url: o.link, domain: hostOf(o.link) });
    const n = sources.length;
    text += '[' + n + '] ' + (o.title || '') + (o.date ? ' (' + o.date + ')' : '') + '\n' + (o.snippet || '') + '\nURL: ' + o.link + '\n\n';
  });
  return { text: text.trim(), sources };
}

async function makeSearchQuery(messages, key) {
  const last = messages[messages.length - 1].content || 'the attached file';
  if (messages.length < 2) return last.slice(0, 200);
  try {
    const r = await fetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: FAST_MODEL,
        max_tokens: 60,
        system: 'Rewrite the last user message as one standalone Google search query, using the earlier conversation for context. Reply with the query only, no quotes.',
        messages: messages.slice(-6).map((m) => ({ role: m.role, content: (m.content || '(attachment)').slice(0, 2000) }))
      })
    });
    if (!r.ok) return last.slice(0, 200);
    const d = await r.json();
    const q = d && d.content && d.content[0] && d.content[0].text;
    return (q || last).trim().slice(0, 200);
  } catch (e) {
    return last.slice(0, 200);
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Allow', 'POST');
    return res.end('Method not allowed');
  }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};

  const auth = await authenticate(req);
  if (!auth.ok) return deny(res, auth);

  const key = process.env.ANTHROPIC_API_KEY;
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no'
  });
  const send = (o) => { try { res.write(JSON.stringify(o) + '\n'); } catch (e) {} };

  if (!key) {
    send({ type: 'error', message: 'The server has no ANTHROPIC_API_KEY yet. Add it in your hosting settings and redeploy.' });
    return res.end();
  }
  const messages = cleanMessages(body.messages);
  if (!messages.length) {
    send({ type: 'error', message: 'Send a message first.' });
    return res.end();
  }

  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort());

  let results = null;
  if (body.search) {
    if (!process.env.SERPER_API_KEY) {
      send({ type: 'notice', message: 'Google search is not set up on this server, so this answer uses no web results.' });
    } else {
      try {
        send({ type: 'status', message: 'Searching Google' });
        const q = await makeSearchQuery(messages, key);
        send({ type: 'status', message: 'Searching Google for "' + q + '"' });
        results = await googleSearch(q);
        send({ type: 'sources', sources: results.sources });
      } catch (e) {
        send({ type: 'notice', message: 'Google search failed, so this answer uses no web results.' });
      }
    }
  }
  send({ type: 'status', message: 'Thinking' });

  try {
    const r = await fetch(ANTHROPIC_URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 4096, system: systemPrompt(results), messages: toApiMessages(messages), stream: true })
    });
    if (!r.ok) {
      let msg = 'The AI service returned an error (' + r.status + ').';
      if (r.status === 401) msg = 'The Anthropic API key is not valid. Check ANTHROPIC_API_KEY.';
      if (r.status === 429) msg = 'Too many requests right now. Try again in a moment.';
      if (r.status === 400 || r.status === 404) {
        try { const j = await r.json(); if (j && j.error && j.error.message) msg = j.error.message; } catch (e) {}
      }
      send({ type: 'error', message: msg });
      return res.end();
    }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        let ev;
        try { ev = JSON.parse(line.slice(5).trim()); } catch (e) { continue; }
        if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') {
          send({ type: 'text', t: ev.delta.text });
        } else if (ev.type === 'error') {
          send({ type: 'error', message: (ev.error && ev.error.message) || 'The AI service stopped unexpectedly.' });
        }
      }
    }
    send({ type: 'done' });
  } catch (e) {
    if (!ctrl.signal.aborted) send({ type: 'error', message: 'Could not reach the AI service. Try again.' });
  }
  res.end();
};
