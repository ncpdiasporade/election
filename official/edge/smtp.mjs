import { randomBytes } from 'node:crypto';
import { emailAddress } from '../server/validation.mjs';

const crlf = '\r\n';

function encode64(value) {
  return Buffer.from(value, 'utf8').toString('base64');
}

function wrap64(value) {
  return encode64(value).match(/.{1,76}/g)?.join(crlf) ?? '';
}

function subjectHeader(subject) {
  const words = [];
  let word = '';
  for (const character of subject) {
    if (Buffer.byteLength(word + character) > 42) {
      words.push(word);
      word = '';
    }
    word += character;
  }
  words.push(word);
  return words.map(part => `=?UTF-8?B?${encode64(part)}?=`).join(crlf + ' ');
}

function compose(from, to, { subject, text, messageId, attachments = [] }) {
  if (!/^<[a-f0-9]{64}@[a-z0-9.-]+>$/i.test(messageId)) throw new Error('Invalid message ID.');
  const headers = [
    `From: ${from}`, `To: ${to}`, `Subject: ${subjectHeader(subject)}`,
    `Date: ${new Date().toUTCString()}`, `Message-ID: ${messageId}`, 'MIME-Version: 1.0',
  ];
  const body = ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap64(text)];
  if (!attachments.length) return [...headers, ...body].join(crlf);
  const boundary = 'ncpda-' + randomBytes(18).toString('hex');
  const parts = [...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`, '', `--${boundary}`, ...body];
  for (const { filename, content } of attachments) {
    if (filename !== 'election-results.csv' || typeof content !== 'string') throw new Error('Invalid attachment.');
    parts.push(`--${boundary}`, 'Content-Type: text/csv; charset=UTF-8',
      `Content-Disposition: attachment; filename="${filename}"`, 'Content-Transfer-Encoding: base64', '', wrap64(content));
  }
  return [...parts, `--${boundary}--`].join(crlf);
}

function channel(socket) {
  const reader = socket.readable.getReader();
  const writer = socket.writable.getWriter();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let pending = '';

  async function line() {
    while (!pending.includes(crlf)) {
      const { value, done } = await reader.read();
      if (done) throw new Error('SMTP closed its response.');
      pending += decoder.decode(value, { stream: true });
      if (pending.length > 32_768) throw new Error('SMTP response is too long.');
    }
    const end = pending.indexOf(crlf);
    const next = pending.slice(0, end);
    pending = pending.slice(end + crlf.length);
    return next;
  }

  async function response(...expected) {
    const lines = [];
    let code;
    for (let index = 0; index < 64; index++) {
      const reply = /^(\d{3})([- ]?)(.*)$/.exec(await line());
      if (!reply || (code && Number(reply[1]) !== code)) throw new Error('Invalid SMTP reply.');
      code = Number(reply[1]);
      lines.push(reply[3]);
      if (reply[2] !== '-') {
        if (!expected.includes(code)) throw new Error('SMTP did not accept the requested operation.');
        return lines;
      }
    }
    throw new Error('Too many SMTP reply lines.');
  }

  async function write(text) {
    await writer.write(encoder.encode(text + crlf));
  }

  return {
    response,
    async command(text, ...expected) {
      await write(text);
      return response(...expected);
    },
    dispose() {
      reader.releaseLock();
      writer.releaseLock();
    },
  };
}

export function createEdgeMailer({ host, port, user, password, from }, { connect }) {
  const sender = emailAddress(from);
  if (typeof host !== 'string' || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) || port !== 465
      || typeof user !== 'string' || !user || user.includes('\0') || typeof password !== 'string' || !password || password.includes('\0')) {
    throw new Error('Set the authenticated implicit TLS mail connection.');
  }
  return {
    async send(message) {
      const to = emailAddress(message.to);
      const data = compose(sender, to, message);
      const socket = connect({ hostname: host, port }, { secureTransport: 'on', allowHalfOpen: false });
      const smtp = channel(socket);
      let timeout;
      const transfer = async () => {
        await socket.opened;
        await smtp.response(220);
        const reply = await smtp.command(`EHLO ${sender.split('@')[1]}`, 250);
        const mechanisms = reply.find(line => /^AUTH(?:[ =])/i.test(line))?.slice(5).toUpperCase().split(/\s+/) ?? [];
        if (mechanisms.includes('PLAIN')) {
          await smtp.command(`AUTH PLAIN ${encode64(`\0${user}\0${password}`)}`, 235);
        } else if (mechanisms.includes('LOGIN')) {
          await smtp.command('AUTH LOGIN', 334);
          await smtp.command(encode64(user), 334);
          await smtp.command(encode64(password), 235);
        } else {
          throw new Error('SMTP authentication mechanism is unavailable.');
        }
        await smtp.command(`MAIL FROM:<${sender}>`, 250);
        await smtp.command(`RCPT TO:<${to}>`, 250, 251);
        await smtp.command('DATA', 354);
        await smtp.command(data.replace(/(^|\r\n)\./g, '$1..') + crlf + '.', 250);
      };
      try {
        void socket.closed.catch(() => {});
        await Promise.race([transfer(), new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('SMTP request timed out.')), 16_000);
        })]);
      } finally {
        clearTimeout(timeout);
        void socket.close().catch(() => {});
        smtp.dispose();
      }
    },
  };
}
