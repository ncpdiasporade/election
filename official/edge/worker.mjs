import { DurableObject } from 'cloudflare:workers';
import { connect } from 'cloudflare:sockets';
import { isIP } from 'node:net';
import { createElectionApi } from '../server/api.mjs';
import { createEdgeMailer } from './smtp.mjs';
import { openEdgeElectionStore } from './store.mjs';

export function createEdgeApi(storage, env, mailer) {
  const origin = new URL(env.ELECTION_ORIGIN);
  const local = ['127.0.0.1', 'localhost'].includes(origin.hostname);
  if (origin.origin !== env.ELECTION_ORIGIN || (origin.protocol !== 'https:' && !(local && origin.protocol === 'http:'))) {
    throw new Error('Invalid election origin.');
  }
  const inviteKey = Buffer.from(env.ELECTION_INVITE_KEY, 'base64url');
  if (inviteKey.length !== 32 || inviteKey.toString('base64url') !== env.ELECTION_INVITE_KEY) {
    throw new Error('Invalid invitation key.');
  }
  const store = openEdgeElectionStore(storage, {
    inviteKey, adminEmail: env.ELECTION_ADMIN_EMAIL, adminPasswordHash: env.ELECTION_ADMIN_PASSWORD_HASH,
  });
  return createElectionApi({ store, mailer, origin: origin.origin });
}

export class OfficialElectionState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const mailer = {
      send(message) {
        return createEdgeMailer({
          host: env.SMTP_HOST, port: Number(env.SMTP_PORT), user: env.SMTP_USER,
          password: env.SMTP_PASSWORD, from: env.SMTP_FROM,
        }, { connect }).send(message);
      },
    };
    this.handle = createEdgeApi(ctx.storage, env, mailer);
  }

  fetch(request) {
    const address = request.headers.get('X-Election-Client-IP') ?? '';
    return this.handle(request, isIP(address) ? address : '');
  }
}

// Only the Pages project's private binding may reach the election database.
export default { fetch: () => new Response(null, { status: 404 }) };
