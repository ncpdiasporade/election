export const Limits = Object.freeze({ voters: 1000, candidates: 1000, positions: 30, observers: 5 });

export class ElectionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ElectionError';
    this.code = code;
  }
}

export function requireCondition(condition, code, message) {
  if (!condition) throw new ElectionError(code, message);
}

export function cleanText(value, label, maxLength = 100) {
  const text = typeof value === 'string' ? value.trim().normalize('NFC') : '';
  requireCondition(text && text.length <= maxLength && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(text),
    'invalid_input', `${label} must contain 1 to ${maxLength} characters on one line.`);
  return text;
}

export function emailAddress(value) {
  const email = cleanText(value, 'Email', 254).toLowerCase();
  requireCondition(/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email),
    'invalid_input', 'Enter a valid email address.');
  return email;
}

function mobileNumber(value) {
  const mobile = cleanText(value, 'Mobile number', 40).replace(/[\s()-]/g, '');
  requireCondition(/^\+?[0-9]{6,15}$/.test(mobile), 'invalid_input', 'Enter a valid mobile number.');
  return mobile;
}

function requireRows(rows, maximum, label) {
  requireCondition(Array.isArray(rows) && rows.length > 0 && rows.length <= maximum,
    'invalid_input', `Add 1 to ${maximum} ${label}.`);
  requireCondition(rows.every(row => row && typeof row === 'object' && !Array.isArray(row)),
    'invalid_input', `Check the ${label} list.`);
}

export function voterRows(rows) {
  requireRows(rows, Limits.voters, 'voters');
  const emails = new Set();
  return rows.map(({ firstName, lastName, mobile, email }) => {
    const normalizedEmail = emailAddress(email);
    requireCondition(!emails.has(normalizedEmail), 'invalid_input', 'The voter list contains a repeated email address.');
    emails.add(normalizedEmail);
    return {
      firstName: cleanText(firstName, 'First name'),
      lastName: cleanText(lastName, 'Last name'),
      mobile: mobileNumber(mobile),
      email: normalizedEmail,
    };
  });
}

export function candidateRows(rows) {
  requireRows(rows, Limits.candidates, 'candidates');
  const positions = new Map();
  for (const { name, position, mobile } of rows) {
    const candidateName = cleanText(name, 'Candidate name');
    const positionName = cleanText(position, 'Position');
    const positionKey = positionName.toLowerCase();
    if (!positions.has(positionKey)) positions.set(positionKey, { name: positionName, candidates: new Map() });
    const group = positions.get(positionKey).candidates;
    const candidateKey = candidateName.toLowerCase();
    requireCondition(!group.has(candidateKey), 'invalid_input', 'A candidate name is repeated within one position.');
    group.set(candidateKey, { name: candidateName, mobile: mobileNumber(mobile) });
  }
  requireCondition(positions.size <= Limits.positions, 'invalid_input', `Use up to ${Limits.positions} positions.`);
  return [...positions.values()].map(({ name, candidates }) => ({ name, candidates: [...candidates.values()] }));
}

export function observerEmails(value) {
  requireCondition(Array.isArray(value) && value.length >= 3 && value.length <= Limits.observers,
    'invalid_input', 'Enter three to five observer email addresses.');
  const emails = value.map(emailAddress);
  requireCondition(new Set(emails).size === emails.length, 'invalid_input', 'The observer email addresses must be different.');
  return emails;
}
