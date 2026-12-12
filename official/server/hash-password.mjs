import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { hashPassword } from './store.mjs';

if (!process.stdin.isTTY) {
  console.error('Run this command in an interactive terminal.');
  process.exitCode = 1;
} else {
  const masked = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const terminal = createInterface({ input: process.stdin, output: masked, terminal: true });
  try {
    process.stderr.write('New administrator password: ');
    const password = await terminal.question('');
    process.stderr.write('\nRepeat the password: ');
    const confirmation = await terminal.question('');
    process.stderr.write('\n');
    if (password !== confirmation || password.length < 16 || password.length > 200) {
      console.error('Use a matching password between 16 and 200 characters.');
      process.exitCode = 1;
    } else {
      process.stdout.write(`${hashPassword(password)}\n`);
    }
  } finally {
    terminal.close();
  }
}
