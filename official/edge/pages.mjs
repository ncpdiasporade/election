function closedPortalConfig() {
  return new Response('export const officialElection = { status: "unconfigured", native: false };', {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const config = url.pathname === '/official-election.mjs' && ['GET', 'HEAD'].includes(request.method);
    const isBackend = url.pathname.startsWith('/api/') || config || url.pathname === '/healthz';
    if (!isBackend) return env.ASSETS.fetch(request);
    if (url.origin !== env.ELECTION_ORIGIN) {
      if (config) return closedPortalConfig();
      return Response.json({ error: 'invalid_origin' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    }
    const headers = new Headers(request.headers);
    headers.delete('X-Election-Client-IP');
    const peer = headers.get('CF-Connecting-IP');
    if (peer) headers.set('X-Election-Client-IP', peer);
    try {
      const state = env.ELECTION_STATE.jurisdiction('eu').getByName('ncpda-germany-official');
      const response = await state.fetch(new Request(request, { headers }));
      return config && !response.ok ? closedPortalConfig() : response;
    } catch {
      if (config) return closedPortalConfig();
      return Response.json({ error: 'server_error' }, {
        status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '10' },
      });
    }
  },
};
