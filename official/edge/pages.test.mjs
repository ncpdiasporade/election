import assert from 'node:assert/strict';
import { test } from 'node:test';
import pages from './pages.mjs';

test('a backend outage leaves the portal module available in its closed state', async () => {
  const origin = 'https://election.example.test';
  const env = { ELECTION_ORIGIN: origin, ELECTION_STATE: { jurisdiction() { throw new Error('Offline'); } } };
  const config = await pages.fetch(new Request(`${origin}/official-election.mjs`), env);
  assert.equal(config.status, 200);
  assert.match(await config.text(), /status: "unconfigured", native: false/);
  const api = await pages.fetch(new Request(`${origin}/api/election`), env);
  assert.equal(api.status, 503);
});

test('the alternate Pages hostname keeps authenticated endpoints closed', async () => {
  const env = { ELECTION_ORIGIN: 'https://election.example.test' };
  const response = await pages.fetch(new Request('https://election.pages.dev/api/auth/admin', { method: 'POST' }), env);
  assert.equal(response.status, 403);
});
