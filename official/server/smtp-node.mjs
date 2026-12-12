import nodemailer from 'nodemailer';

export function createSmtpMailer({ host, port, user, password, from }) {
  const transport = nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: port === 587,
    auth: { user, pass: password },
    tls: { minVersion: 'TLSv1.2' },
    connectionTimeout: 8_000, greetingTimeout: 8_000, socketTimeout: 12_000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  return {
    async send(message) {
      const { accepted } = await transport.sendMail({ from, ...message });
      if (accepted.length !== 1) throw new Error('SMTP did not accept the message.');
    },
  };
}
