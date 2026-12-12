import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEdgeMailer } from './smtp.mjs';

const config = { host: 'smtp.example.test', port: 465, user: 'sender@example.test', password: 'fake-key', from: 'sender@example.test' };
const message = {
  to: 'voter@example.test', messageId: `<${'a'.repeat(64)}@election.example.test>`,
  subject: 'Election report | নির্বাচনের ফল', text: 'মোট ভোট ১',
  attachments: [{ filename: 'election-results.csv', content: 'Position,Count\nChair,1' }],
};

function fixture(replies) {
  const writes = [];
  const bytes = new TextEncoder();
  let reading;
  let closed = false;
  const connect = (address, options) => {
    assert.deepEqual(address, { hostname: config.host, port: 465 });
    assert.equal(options.secureTransport, 'on');
    return {
      readable: new ReadableStream({ start(controller) {
        reading = controller;
        reading.enqueue(bytes.encode('220 Fixture ready\r\n'));
      } }),
      writable: new WritableStream({ write(chunk) {
        writes.push(Buffer.from(chunk).toString());
        for (const fragment of replies[writes.length - 1] ?? []) reading.enqueue(bytes.encode(fragment));
      } }),
      opened: Promise.resolve(), closed: Promise.resolve(),
      async close() { closed = true; reading.close(); },
    };
  };
  return { connect, writes, isClosed: () => closed };
}

test('SMTP sends one TLS-authenticated, MIME-encoded message for the intended recipient', async () => {
  const { connect, writes, isClosed } = fixture([
    ['250-fixture\r\n250-AUTH PLAIN ', 'LOGIN\r\n250 SIZE 400000\r\n'], ['235 Authenticated\r\n'],
    ['250 Sender OK\r\n'], ['250 Recipient OK\r\n'], ['354 Continue\r\n'], ['250 Accepted\r\n'],
  ]);
  await createEdgeMailer(config, { connect }).send(message);
  assert.equal(writes.length, 6);
  assert.match(writes[1], /^AUTH PLAIN /);
  assert.equal(writes[3], 'RCPT TO:<voter@example.test>\r\n');
  assert.match(writes[5], /multipart\/mixed/);
  assert.match(writes[5], /filename="election-results.csv"/);
  assert.ok(writes[5].includes(Buffer.from(message.text).toString('base64')));
  assert.ok(writes[5].endsWith('\r\n.\r\n'));
  assert.equal(isClosed(), true);
});

test('SMTP rejects a failed envelope and never sends its body', async () => {
  const { connect, writes, isClosed } = fixture([
    ['250-AUTH PLAIN\r\n250 OK\r\n'], ['235 Authenticated\r\n'],
    ['250 Sender OK\r\n'], ['550 Recipient refused\r\n'],
  ]);
  await assert.rejects(createEdgeMailer(config, { connect }).send(message), /did not accept/);
  assert.equal(writes.length, 4);
  assert.equal(isClosed(), true);
});
