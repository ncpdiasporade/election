import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../server/passwords.mjs';

async function configure() {
  if (!process.stdin.isTTY) throw new Error('Open an interactive terminal to enter the election passwords.');
  const masked = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const terminal = createInterface({ input: process.stdin, output: masked, terminal: true });
  async function ask(prompt) {
    process.stderr.write(`${prompt} (hidden): `);
    const value = await terminal.question('');
    process.stderr.write('\n');
    return value;
  }
  let settings;
  try {
    const password = await ask('Choose a new election admin password');
    const confirm = await ask('Repeat the election admin password');
    if (password.length < 16 || password.length > 200 || password !== confirm) {
      throw new Error('The passwords must match and be between 16 and 200 characters.');
    }
    const mailPassword = (await ask('Gmail app password for the sender mailbox')).replace(/\s/g, '');
    if (!/^[a-z0-9]{16}$/i.test(mailPassword)) throw new Error('Enter the 16-character Gmail app password.');
    settings = { ELECTION_ADMIN_PASSWORD_HASH: hashPassword(password), SMTP_PASSWORD: mailPassword };
  } finally {
    terminal.close();
  }
  const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
  const config = fileURLToPath(new URL('./wrangler.state.toml', import.meta.url));
  const command = spawn(process.execPath, [wrangler, 'secret', 'bulk', '--config', config], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  command.stdin.on('error', () => {});
  command.stdin.end(JSON.stringify(settings));
  const [code] = await once(command, 'exit');
  if (code !== 0) throw new Error('Cloudflare did not save the election secrets.');
  process.stdout.write('Election credentials are saved in Cloudflare.\n');
}

configure().catch(error => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
