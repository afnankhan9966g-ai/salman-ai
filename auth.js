/*
  Login check shared by the server functions.
  If SUPABASE_URL and SUPABASE_ANON_KEY are not set, login is switched off and everyone can use the site.
  If they are set, every request must carry a valid sign-in token.
  Optional: ALLOWED_EMAILS = comma separated list. When set, only these emails may use the site.
*/
async function authenticate(req) {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const anon = process.env.SUPABASE_ANON_KEY || '';
  if (!url || !anon) return { ok: true, user: null };

  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return { ok: false, status: 401, message: 'Please sign in to continue.' };

  try {
    const r = await fetch(url + '/auth/v1/user', { headers: { Authorization: 'Bearer ' + token, apikey: anon } });
    if (!r.ok) return { ok: false, status: 401, message: 'Your session expired. Please sign in again.' };
    const user = await r.json();
    const list = (process.env.ALLOWED_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
    if (list.length && !list.includes(String(user.email || '').toLowerCase())) {
      return { ok: false, status: 403, message: 'This account is not allowed to use the site.' };
    }
    return { ok: true, user };
  } catch (e) {
    return { ok: false, status: 503, message: 'Could not check your login. Try again.' };
  }
}

function deny(res, a) {
  res.statusCode = a.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: a.message }));
}

module.exports = { authenticate, deny };
