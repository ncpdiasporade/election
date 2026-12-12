export function node(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    element.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child !== null && child !== undefined && child !== false) element.append(child);
  }
  return element;
}

export async function api(path, body) {
  const options = { cache: 'no-store', credentials: 'same-origin' };
  if (body !== undefined) {
    options.method = 'POST';
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetch('/api' + path, options);
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error('Election request failed');
    error.code = result?.error ?? 'unavailable';
    error.status = response.status;
    throw error;
  }
  return result;
}

export function button(text, { secondary = false, danger = false, type = 'button', disabled = false } = {}) {
  const style = secondary ? 'official-secondary' : 'official-button';
  return node('button', { type, disabled, class: 'button ' + style + (danger ? ' official-danger' : '') }, text);
}

export function link(text, href, secondary = false) {
  return node('a', { class: 'button ' + (secondary ? 'official-secondary' : 'official-button'), href }, text);
}

export function heading(text, description) {
  return node('header', {}, node('h1', { id: 'page-title', tabindex: '-1' }, text),
    description ? node('p', { class: 'official-lead' }, description) : null);
}

export function card(title, ...children) {
  return node('section', { class: 'official-card' }, node('h2', {}, title), ...children);
}

export function actions(...children) {
  return node('div', { class: 'official-actions' }, ...children);
}

export function field(text, attributes, value) {
  const input = node('input', attributes);
  if (value !== undefined) input.value = value;
  return [node('label', {}, text, input), input];
}

export function hint(text) {
  return node('p', { class: 'official-muted' }, text);
}

export function feedback() {
  return node('p', { class: 'official-feedback', role: 'status' });
}

export function showFeedback(element, message, error = false) {
  element.setAttribute('role', error ? 'alert' : 'status');
  element.className = 'official-feedback ' + (error ? 'official-error' : 'official-good');
  element.textContent = message;
}

export function metrics(items) {
  return node('dl', { class: 'official-metrics' }, items.map(([name, value]) =>
    node('div', {}, node('dt', {}, name), node('dd', {}, value ?? '—'))));
}

export function table(headers, rows, label) {
  return node('div', { class: 'official-table', role: 'region', tabindex: '0', 'aria-label': label },
    node('table', {},
      node('thead', {}, node('tr', {}, headers.map(text => node('th', { scope: 'col' }, text)))),
      node('tbody', {}, rows.map(row => node('tr', {}, row.map(text => node('td', {}, text)))))));
}

export function localeTools(t, language) {
  const locale = language === 'bn' ? 'bn' : 'en-GB';
  const numberFormat = new Intl.NumberFormat(locale);
  const dateFormat = new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin',
  });
  return {
    number(value) {
      return Number.isFinite(value) ? numberFormat.format(value) : '—';
    },
    date(value) {
      return value ? dateFormat.format(value) : '—';
    },
    statusLabel(status) {
      return {
        unconfigured: t('No election scheduled', 'ভোটের দিন এখনো ঠিক হয়নি'),
        draft: t('Preparing the election', 'ভোটের প্রস্তুতি চলছে'),
        open: t('Voting open', 'ভোট চলছে'),
        closed: t('Voting closed', 'ভোট শেষ হয়েছে'),
        certified: t('Results published', 'ফল প্রকাশ হয়েছে'),
      }[status] ?? t('Election status unavailable', 'ভোটের খবর এখন দেখা যাচ্ছে না');
    },
  };
}

export function errorMessage(t, error) {
  const code = String(error?.code ?? '').toLowerCase().replaceAll('_', '-');
  const messages = {
    'invalid-credentials': t('Check the sign-in details and try again.', 'লগইনের তথ্য মিলিয়ে আবার চেষ্টা করুন।'),
    unauthorized: t('Sign in to continue.', 'এগোতে লগইন করুন।'),
    forbidden: t('This action requires a different account.', 'এই কাজের জন্য অন্য অ্যাকাউন্ট লাগবে।'),
    'invalid-ballot': t('Check your choices for every position.', 'প্রতি পদের জন্য কাকে বেছেছেন মিলিয়ে দেখুন।'),
    'invitation-expired': t('This invitation has expired. Contact the election committee for help.', 'আমন্ত্রণের সময় শেষ। সাহায্যের জন্য নির্বাচন কমিটির সাথে যোগাযোগ করুন।'),
    'invitation-used': t('This invitation has already been used. Contact the election committee for help.', 'এই আমন্ত্রণ একবার ব্যবহার হয়েছে। সাহায্যের জন্য নির্বাচন কমিটির সাথে যোগাযোগ করুন।'),
    'voting-closed': t('The voting window is closed.', 'ভোট দেওয়ার সময় শেষ।'),
    'election-not-open': t('Voting is currently closed.', 'এখন ভোট দেওয়া যাচ্ছে না।'),
    'invitation-closed': t('The voter sign-in window has closed.', 'ভোটারের লগইনের সময় শেষ।'),
    'not-ready': t('Finish the election setup and check that all invitations were delivered.', 'ভোটের সেটআপ শেষ করুন আর সব আমন্ত্রণ গেছে কি না দেখুন।'),
    'invalid-email': t('Check the email addresses and try again.', 'ইমেইল ঠিকানাগুলো মিলিয়ে আবার চেষ্টা করুন।'),
    'invalid-request': t('Check the information you entered and try again.', 'যে তথ্য দিয়েছেন তা মিলিয়ে আবার চেষ্টা করুন।'),
    'invalid-input': t('Check the information you entered and try again.', 'যে তথ্য দিয়েছেন তা মিলিয়ে আবার চেষ্টা করুন।'),
    'draft-locked': t('Lists are locked after invitation sending starts. Reset the invitations to correct a list.', 'আমন্ত্রণ পাঠানো শুরু হলে তালিকা লক হয়। তালিকা ঠিক করতে আমন্ত্রণ বাতিল করুন।'),
    'delivery-in-progress': t('Email is already being sent. Wait for the current batch, then refresh.', 'এখন ইমেইল যাচ্ছে। এই ধাপ শেষ হলে পাতা আবার লোড করুন।'),
    'results-unavailable': t('Results are not available yet.', 'ফল এখনো দেখা যাবে না।'),
    'reissue-unavailable': t('A fresh invitation is unavailable. Check that the voter has not voted and sign-in is still open.', 'নতুন আমন্ত্রণ দেওয়া যাচ্ছে না। ভোটার ভোট দিয়েছেন কি না আর লগইনের সময় আছে কি না দেখুন।'),
    'too-many-requests': t('Too many attempts. Wait a little and try again.', 'অনেকবার চেষ্টা করা হয়েছে। একটু পরে আবার চেষ্টা করুন।'),
    unavailable: t('We could not reach the election site. Check your connection and try again.', 'ভোটের সাইটে যোগাযোগ করা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।'),
  };
  if (messages[code]) return messages[code];
  if (error?.status === 401) return messages['invalid-credentials'];
  if (error?.status === 403) return messages.forbidden;
  if (error?.status === 429) return messages['too-many-requests'];
  if (error?.status >= 500) return messages.unavailable;
  return t('We could not complete this action. Check the current election status and try again.',
    'কাজটি শেষ করা যায়নি। ভোটের এখনকার অবস্থা দেখে আবার চেষ্টা করুন।');
}

export function resultsView(t, tools, result) {
  const { number } = tools;
  return node('div', { class: 'official-grid' }, result.positions.map(position => card(position.name,
    table([t('Candidate', 'প্রার্থী'), t('Votes', 'ভোট')],
      position.candidates.map(candidate => [candidate.name, number(candidate.votes)]), position.name))));
}
