/* Tells the page which features are switched on. Only public values are returned. */
module.exports = function handler(req, res) {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const anon = process.env.SUPABASE_ANON_KEY || '';
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({
    auth: !!(url && anon),
    supabaseUrl: url && anon ? url : '',
    supabaseAnonKey: url && anon ? anon : '',
    google: process.env.ENABLE_GOOGLE_LOGIN === 'true',
    search: !!process.env.SERPER_API_KEY,
    images: !!process.env.OPENAI_API_KEY
  }));
};
