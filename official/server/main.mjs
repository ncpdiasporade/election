import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { createElectionServer } from './http.mjs';
import { createSmtpMailer } from './smtp-node.mjs';
import { openElectionStore } from './store-node.mjs';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the server configuration.`);
  return value;
}

function email(name) {
  const value = required(name);
  if (!/^[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[^\s@<>(),;:]+$/.test(value)) {
    throw new Error(`${name} must be a single email address.`);
  }
  return value;
}

async function main() {
  const originValue = required('ELECTION_ORIGIN');
  let url;
  try { url = new URL(originValue); } catch { throw new Error('ELECTION_ORIGIN must be the canonical site origin.'); }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (originValue !== url.origin || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('ELECTION_ORIGIN must be the canonical HTTPS origin, without a trailing slash.');
  }
  const databasePath = required('ELECTION_DATABASE');
  if (!isAbsolute(databasePath)) throw new Error('ELECTION_DATABASE must be an absolute path on the persistent data directory.');
  const key = required('ELECTION_INVITE_KEY');
  const inviteKey = Buffer.from(key, 'base64url');
  if (inviteKey.length !== 32 || inviteKey.toString('base64url') !== key) {
    throw new Error('ELECTION_INVITE_KEY must be 32 random bytes encoded as base64url.');
  }
  const adminEmail = email('ELECTION_ADMIN_EMAIL');
  const adminPasswordHash = required('ELECTION_ADMIN_PASSWORD_HASH');
  const smtpHost = required('SMTP_HOST');
  const smtpPort = Number(required('SMTP_PORT'));
  if (![465, 587].includes(smtpPort)) throw new Error('SMTP_PORT must be 465 or 587 for authenticated TLS email.');
  const mailer = createSmtpMailer({
    host: smtpHost, port: smtpPort, user: required('SMTP_USER'),
    password: required('SMTP_PASSWORD'), from: email('SMTP_FROM'),
  });
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '127.0.0.1';
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('PORT must be a valid TCP port.');
  const trustProxy = process.env.ELECTION_LOCAL_PROXY === 'true';
  if (trustProxy && host !== '127.0.0.1') throw new Error('ELECTION_LOCAL_PROXY requires HOST=127.0.0.1.');

  process.umask(0o077);
  mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
  const store = openElectionStore({ databasePath, inviteKey, adminEmail, adminPasswordHash });
  const server = createElectionServer({ store, mailer, origin: url.origin, trustProxy });
  server.on('error', () => {
    console.error('Election server could not listen on its configured address.');
    process.exitCode = 1;
    store.close();
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => store.close()));
  }
  server.listen(port, host, () => console.log('Election portal listening.'));
}

main().catch(error => {
  console.error(error.message.startsWith('Set ') || /^(ELECTION_|SMTP_|PORT )/.test(error.message)
    ? error.message : 'Election server could not start. Check the configuration and access to the data directory.');
  process.exitCode = 1;
});
