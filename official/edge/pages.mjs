export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isBackend = url.pathname.startsWith('/api/') || ['/official-election.mjs', '/healthz'].includes(url.pathname);
    if (!isBackend) return env.ASSETS.fetch(request);
    if (url.origin !== env.ELECTION_ORIGIN) {
      return Response.json({ error: 'invalid_origin' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    }
    const headers = new Headers(request.headers);
    headers.delete('X-Election-Client-IP');
    const peer = headers.get('CF-Connecting-IP');
    if (peer) headers.set('X-Election-Client-IP', peer);
    try {
      const state = env.ELECTION_STATE.jurisdiction('eu').getByName('ncpda-germany-official');
      return await state.fetch(new Request(request, { headers }));
    } catch {
      return Response.json({ error: 'server_error' }, {
        status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '10' },
      });
    }
  },
};
