/*
  Image creation. Claude cannot draw pictures, so this uses the OpenAI Images API.
  Environment variables:
    OPENAI_API_KEY        required for this feature (platform.openai.com)
    OPENAI_IMAGE_MODEL    optional, default gpt-image-1
    IMPROVE_IMAGE_PROMPTS optional, default on. Set to "false" to send the prompt exactly as typed.
  The prompt is first expanded by Claude into a richer description, which gives better pictures.
*/
const { authenticate, deny } = require('../lib/auth');

const IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1';
const FAST_MODEL = process.env.ANTHROPIC_FAST_MODEL || 'claude-haiku-5-5';

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

async function improvePrompt(prompt) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || process.env.IMPROVE_IMAGE_PROMPTS === 'false' || prompt.length > 300) return prompt;
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AbortSignal.timeout(12000),
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: FAST_MODEL,
        max_tokens: 300,
        system: 'You write prompts for an image generator. Turn the user idea into one vivid prompt of 2 to 4 sentences: subject, setting, style, lighting, colour, composition. Keep the user intent and any text they want in the image exactly. Do not add anything harmful. Reply with the prompt only.',
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (!r.ok) return prompt;
    const d = await r.json();
    const t = d && d.content && d.content[0] && d.content[0].text;
    return t ? t.trim().slice(0, 1500) : prompt;
  } catch (e) {
    return prompt;
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.statusCode = 405; res.setHeader('Allow', 'POST'); return res.end('Method not allowed'); }
  const a = await authenticate(req);
  if (!a.ok) return deny(res, a);

  const key = process.env.OPENAI_API_KEY;
  if (!key) return json(res, 501, { error: 'Image creation is not set up on this server. Add OPENAI_API_KEY and redeploy.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const prompt = String((body && body.prompt) || '').trim().slice(0, 1000);
  if (!prompt) return json(res, 400, { error: 'Describe the image you want.' });

  const finalPrompt = await improvePrompt(prompt);
  const modern = /^gpt-image/.test(IMAGE_MODEL);
  const payload = modern
    ? { model: IMAGE_MODEL, prompt: finalPrompt, size: '1024x1024', quality: 'medium', output_format: 'jpeg', n: 1 }
    : { model: IMAGE_MODEL, prompt: finalPrompt, size: '1024x1024', response_format: 'b64_json', n: 1 };

  try {
    const r = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      signal: AbortSignal.timeout(55000),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      let msg = (d && d.error && d.error.message) || 'The image service returned an error (' + r.status + ').';
      if (r.status === 401) msg = 'The OpenAI key is not valid. Check OPENAI_API_KEY.';
      if (r.status === 429) msg = 'Too many image requests, or the OpenAI account has no credit left.';
      return json(res, 502, { error: msg });
    }
    const b64 = d && d.data && d.data[0] && d.data[0].b64_json;
    if (!b64) return json(res, 502, { error: 'No image came back. Try a different description.' });
    return json(res, 200, { mime: modern ? 'image/jpeg' : 'image/png', b64, prompt: finalPrompt });
  } catch (e) {
    return json(res, 504, { error: 'Image creation took too long. Try again.' });
  }
};
