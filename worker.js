// Cloudflare Worker: the public "front door" for Meta's WhatsApp webhooks.
// Google Apps Script cannot read request headers, so it cannot check Meta's signature. This worker does it:
//   1. answers Meta's one-time callback check (GET)
//   2. verifies the X-Hub-Signature-256 header with your App Secret (POST)
//   3. passes only genuine messages on to your Apps Script, together with a shared secret key
// Settings (Worker > Settings > Variables and Secrets, add all four as "Secret"):
//   VERIFY_TOKEN = the same text you type as "Verify token" in the Meta webhook settings
//   APP_SECRET   = Meta app > Settings > Basic > App secret
//   APPS_SCRIPT_URL = your Apps Script web app URL (ends with /exec)
//   HOOK_KEY     = the same long random text as the WA_HOOK_KEY script property

const enc = new TextEncoder();

async function validSignature(raw, header, secret) {
  if (!header || !header.startsWith('sha256=') || !secret) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const sig = header.slice(7).match(/.{1,2}/g);
  if (!sig || sig.length !== 32) return false;
  const bytes = new Uint8Array(sig.map(h => parseInt(h, 16)));
  return crypto.subtle.verify('HMAC', key, bytes, enc.encode(raw));   // constant-time comparison
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'GET') {   // Meta checks the callback URL
      const ok = url.searchParams.get('hub.mode') === 'subscribe' && env.VERIFY_TOKEN && url.searchParams.get('hub.verify_token') === env.VERIFY_TOKEN;
      return ok ? new Response(url.searchParams.get('hub.challenge') || '', { status: 200 }) : new Response('Forbidden', { status: 403 });
    }
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

    const raw = await request.text();
    if (raw.length > 300000) return new Response('Too large', { status: 413 });
    if (!(await validSignature(raw, request.headers.get('x-hub-signature-256'), env.APP_SECRET))) {
      return new Response('Invalid signature', { status: 401 });   // not from Meta: dropped here
    }

    // Genuine message: hand it to Apps Script. Meta retries on any non-200, and the script ignores duplicates.
    try {
      const r = await fetch(env.APPS_SCRIPT_URL + '?hook=' + encodeURIComponent(env.HOOK_KEY), {
        method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: raw, redirect: 'follow'
      });
      const t = (await r.text()).trim();
      return t === 'ok' ? new Response('ok', { status: 200 }) : new Response('Upstream error', { status: 502 });
    } catch (e) {
      return new Response('Upstream unreachable', { status: 502 });
    }
  }
};
