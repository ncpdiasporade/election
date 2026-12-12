import { adminView, clearRosterPreviews, observerView } from './committee.mjs';
import {
  actions, api, button, card, errorMessage, feedback, field, heading, hint, link, localeTools,
  metrics, node, resultsView, showFeedback,
} from './view.mjs';

const main = document.querySelector('#content');
const languageControls = document.querySelector('#languages');
const navigation = document.querySelector('.official-nav');
const languageKey = 'ncpda-election-language';
let language = 'bn';
try {
  if ((sessionStorage.getItem(languageKey) ?? localStorage.getItem('ncpda-language')) === 'en') language = 'en';
} catch {
  // Language still works when browser storage is disabled.
}

let pageData = {};
let generation = 0;
let sessionRole = null;
let receipt = null;
let ballotSelections = null;
let ballotConsent = false;
let ballotMode = 'choose';
let committeeRole = 'admin';
let busy = false;

const t = (en, bn) => language === 'en' ? en : bn;
const tools = () => localeTools(t, language);
const navLabels = () => ({
  home: t('Election', 'নির্বাচন'),
  vote: t('Vote', 'ভোট দিন'),
  results: t('Turnout and results', 'ভোটের হিসাব'),
  committee: t('Election committee', 'নির্বাচন কমিটি'),
});

function route() {
  const hash = window.location.hash.slice(1);
  if (hash === 'observer') return 'committee';
  return Object.hasOwn(navLabels(), hash) ? hash : 'home';
}

function syncShell(current) {
  const electionName = t('Official election', 'আসল নির্বাচন');
  const chapter = t('NCP Diaspora Alliance Germany', 'এনসিপি ডায়াসপোরা অ্যালায়েন্স জার্মানি');
  const text = {
    skip: t('Skip to content', 'মূল পাতায় যান'),
    chapter,
    'brand-caption': electionName,
    'footer-chapter': chapter,
    'portal-link': t('Election portal', 'নির্বাচন পোর্টাল'),
  };
  document.documentElement.lang = language;
  document.title = electionName + ' | ' + chapter;
  Object.entries(text).forEach(([id, label]) => { document.getElementById(id).textContent = label; });
  languageControls.setAttribute('aria-label', t('Language', 'ভাষা'));
  languageControls.querySelectorAll('button').forEach(control => {
    control.setAttribute('aria-pressed', String(control.dataset.language === language));
  });
  navigation.setAttribute('aria-label', t('Election pages', 'নির্বাচনের পাতা'));
  const labels = navLabels();
  navigation.querySelectorAll('a').forEach(control => {
    control.textContent = labels[control.dataset.view];
    if (control.dataset.view === current) control.setAttribute('aria-current', 'page');
    else control.removeAttribute('aria-current');
  });
}

function pageError(error) {
  const retry = button(t('Try again', 'আবার চেষ্টা করুন'), { secondary: true });
  retry.addEventListener('click', () => loadPage());
  return card(t('Page unavailable', 'পাতা এখন দেখা যাচ্ছে না'), hint(errorMessage(t, error)), retry);
}

function statusItems(election) {
  const { number, date, statusLabel } = tools();
  const status = [t('Status', 'অবস্থা'), statusLabel(election.status)];
  if (election.status === 'unconfigured' || election.status === 'draft') return [status];
  return [
    status,
    [t('Turnout', 'ভোট পড়েছে'), number(election.ballotsCast) + ' / ' + number(election.eligible)],
    [t('Voting ends (Berlin)', 'ভোট শেষ (বার্লিন)'), date(election.closedAt ?? election.closesAt)],
  ];
}

function home(election) {
  const { statusLabel } = tools();
  const isOpen = election.status === 'open';
  const title = election.title || t('Official election', 'আসল নির্বাচন');
  const state = statusLabel(election.status);
  const book = node('header', { class: 'official-hero' },
    node('p', { class: 'status-mark status-' + election.status }, node('span', { 'aria-hidden': 'true' }), state),
    node('h1', { id: 'page-title', tabindex: '-1' }, title),
    node('p', {}, t('NCP Diaspora Alliance Germany', 'এনসিপি ডায়াসপোরা অ্যালায়েন্স জার্মানি')),
    actions(
      isOpen ? link(t('Sign in to vote', 'ভোট দিতে লগইন করুন'), '#vote', true) : null,
      link(election.status === 'certified' ? t('View results', 'ফল দেখুন') : t('Check election status', 'ভোটের খবর দেখুন'),
        '#results', true)));
  return [
    book,
    node('div', { class: 'official-grid' },
      card(t('Voting window', 'ভোটের সময়'), metrics(statusItems(election))),
      card(t('How to vote', 'যেভাবে ভোট দেবেন'),
        node('ol', { class: 'official-log' },
          node('li', {}, t('Open the invitation email from the election committee.', 'নির্বাচন কমিটির পাঠানো আমন্ত্রণের ইমেইল খুলুন।')),
          node('li', {}, t('Sign in within 10 minutes of voting opening.', 'ভোট চালু হওয়ার ১০ মিনিটের মধ্যে লগইন করুন।')),
          node('li', {}, t('Choose your candidates, review your ballot and save your receipt after submission.',
            'প্রার্থী বেছে নিন, পছন্দগুলো মিলিয়ে ভোট জমা দিন, তারপর রসিদ রেখে দিন।'))))),
  ];
}

function verifyReceiptForm() {
  const [label, input] = field(t('Receipt reference', 'রসিদের কোড'), {
    name: 'receipt', required: true, maxlength: 128, autocomplete: 'off', spellcheck: 'false',
  });
  const verify = button(t('Check receipt', 'রসিদ মিলিয়ে দেখুন'), { type: 'submit' });
  const status = feedback();
  const form = node('form', { class: 'official-form' }, label, verify, status);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    verify.disabled = true;
    try {
      const { accepted } = await api('/receipts/verify', { receipt: input.value.trim() });
      showFeedback(status, accepted
        ? t('A ballot was accepted for this receipt.', 'এই রসিদের ভোট জমা হয়েছে।')
        : t('This receipt was not found. Check the code and try again.', 'এই রসিদ পাওয়া যায়নি। কোড মিলিয়ে আবার চেষ্টা করুন।'), !accepted);
    } catch (error) {
      showFeedback(status, errorMessage(t, error), true);
    } finally {
      verify.disabled = false;
    }
  });
  return card(t('Check a ballot receipt', 'ভোটের রসিদ মিলিয়ে দেখুন'),
    hint(t('The receipt confirms that a ballot was accepted. Your choices are separate from this reference.',
      'রসিদ দিয়ে দেখতে পারবেন ভোট জমা হয়েছে কি না। আপনার পছন্দের সাথে এই কোডের যোগ নেই।')),
    form);
}

function resultsPage(election, results) {
  const { date } = tools();
  return [
    heading(t('Turnout and results', 'ভোটের হিসাব')),
    card(election.title || t('Election status', 'ভোটের খবর'),
      metrics(statusItems(election)),
      !results ? hint(t('Candidate totals are published after voting closes and the committee reviews the count.',
        'ভোট শেষ হলে কমিটি হিসাব মিলিয়ে প্রার্থীদের ফল প্রকাশ করবে।')) : null),
    results ? [
      resultsView(t, tools(), results),
      card(t('Published result', 'প্রকাশিত ফল'),
        metrics([[t('Published at (Berlin)', 'ফল প্রকাশ (বার্লিন)'), date(results.certifiedAt)]]),
        results.digest ? node('p', { class: 'official-muted' }, t('Result reference', 'ফলের কোড'), ' ',
          node('code', { class: 'official-receipt' }, results.digest)) : null),
    ] : null,
    verifyReceiptForm(),
  ];
}

function signInCard(role) {
  const voter = role === 'voter';
  const [usernameLabel, username] = field(
    voter ? t('Username from your invitation', 'আমন্ত্রণের ইউজারনেম') : t('Email address', 'ইমেইল ঠিকানা'),
    { type: voter ? 'text' : 'email', name: voter ? 'username' : 'email', required: true, autocomplete: 'username',
      maxlength: 254, autocapitalize: 'none', spellcheck: 'false' });
  const [passwordLabel, password] = field(
    voter ? t('Password from your invitation', 'আমন্ত্রণের পাসওয়ার্ড') : t('Password', 'পাসওয়ার্ড'),
    { type: 'password', name: 'password', required: true, autocomplete: 'current-password', maxlength: 512 });
  const submit = button(t('Sign in', 'লগইন করুন'), { type: 'submit' });
  const result = feedback();
  const signIn = node('form', { class: 'official-form' }, usernameLabel, passwordLabel, submit, result);
  signIn.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const credentials = { [username.name]: username.value.trim(), password: password.value };
      await api('/auth/' + role, credentials);
      password.value = '';
      await loadPage({ focus: true });
    } catch (error) {
      const status = await api('/session').catch(() => null);
      if (status?.role === role) {
        await loadPage({ focus: true });
      } else {
        showFeedback(result, errorMessage(t, error), true);
      }
    } finally {
      submit.disabled = false;
    }
  });
  const roleHeading = {
    voter: t('Voter sign-in', 'ভোটারের লগইন'),
    observer: t('Observer sign-in', 'পর্যবেক্ষকের লগইন'),
    admin: t('Super admin sign-in', 'সুপার অ্যাডমিন লগইন'),
  };
  return card(roleHeading[role],
    voter ? hint(t('Use the sign-in details sent to your email. If you have lost access, contact your election committee.',
      'ইমেইলে পাঠানো তথ্য দিয়ে লগইন করুন। লগইন করতে সমস্যা হলে নির্বাচন কমিটির সাথে যোগাযোগ করুন।')) : null,
    signIn);
}

function signOutControl() {
  const control = button(t('Sign out', 'লগআউট করুন'), { secondary: true });
  const status = feedback();
  control.addEventListener('click', async () => {
    control.disabled = true;
    try {
      await api('/auth/logout', {});
      clearRosterPreviews();
      ballotSelections = null;
      ballotConsent = false;
      ballotMode = 'choose';
      receipt = null;
      await loadPage({ focus: true });
    } catch (error) {
      showFeedback(status, errorMessage(t, error), true);
    } finally {
      control.disabled = false;
    }
  });
  return actions(control, status);
}

function finishedBallot() {
  if (receipt) {
    return [
      heading(t('Your ballot was accepted', 'আপনার ভোট জমা হয়েছে')),
      card(t('Your receipt', 'আপনার রসিদ'),
        hint(t('Save this receipt so you can check later that your ballot was accepted.',
          'রসিদটি রেখে দিন। পরে এর মাধ্যমে দেখে নিতে পারবেন ভোট জমা হয়েছে কি না।')),
        node('code', { class: 'official-receipt' }, receipt),
        link(t('Check a receipt', 'রসিদ মিলিয়ে দেখুন'), '#results', true)),
    ];
  }
  const recover = button(t('Recover my receipt', 'আমার রসিদ দেখান'));
  const message = feedback();
  recover.addEventListener('click', async () => {
    recover.disabled = true;
    try {
      const result = await api('/ballot/receipt');
      receipt = result.receipt;
      render({ focus: true });
    } catch (error) {
      showFeedback(message, errorMessage(t, error), true);
    } finally {
      recover.disabled = false;
    }
  });
  return [
    heading(t('Ballot receipt', 'ভোটের রসিদ')),
    card(t('Recover your receipt', 'আপনার রসিদ আবার দেখুন'),
      hint(t('Your ballot was accepted. You can recover the same receipt for a short time in this browser.',
        'আপনার ভোট জমা হয়েছে। এই ব্রাউজারে অল্প সময়ের জন্য রসিদটি আবার দেখা যাবে।')),
      recover, message),
  ];
}

function ballotPicker(ballot) {
  const { date } = tools();
  const form = node('form', { class: 'official-form' });
  const next = button(t('Review my ballot', 'আমার ভোট মিলিয়ে দেখুন'), { type: 'submit' });
  for (const [index, position] of ballot.positions.entries()) {
    const choices = position.candidates.map(candidate => {
      const input = node('input', { type: 'radio', name: 'position-' + index, value: candidate.id, required: true });
      input.checked = ballotSelections?.[position.id] === candidate.id;
      return node('label', { class: 'official-choice' }, input, candidate.name);
    });
    form.append(node('fieldset', {}, node('legend', {}, position.name), ...choices));
  }
  const check = node('input', { type: 'checkbox', name: 'privacy-notice', required: true });
  check.checked = ballotConsent;
  form.append(
    hint(t('Your choices are recorded separately from your identity. The super admin can check who has voted. While voting is open, the public sees turnout totals.',
      'আপনি কাকে ভোট দিয়েছেন, তা আপনার নামের সাথে রাখা হয় না। কে ভোট দিয়েছেন তা সুপার অ্যাডমিন দেখতে পারেন। ভোট চলার সময় সবার জন্য শুধু মোট কত ভোট পড়েছে তা দেখানো হয়।')),
    node('label', { class: 'official-choice' }, check,
      t('I read how this election handles my ballot.', 'আমার ভোট কীভাবে রাখা হবে, তা আমি পড়েছি।')), next);
  function rememberChoices() {
    const values = new FormData(form);
    ballotSelections = Object.fromEntries(ballot.positions.map((position, index) => [position.id, values.get('position-' + index)]));
    ballotConsent = check.checked;
  }
  form.addEventListener('change', rememberChoices);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    rememberChoices();
    ballotMode = 'review';
    render({ focus: true });
  });
  return [
    heading(t('Choose your candidates', 'প্রার্থী বেছে নিন'),
      t('Select one candidate for each position.', 'প্রতি পদে একজন প্রার্থী বেছে নিন।')),
    card(t('Your ballot', 'আপনার ভোট'), hint(t('Submit by (Berlin)', 'ভোট জমার শেষ সময় (বার্লিন)') + ' · ' + date(ballot.election.closesAt)), form),
  ];
}

function ballotReview(ballot) {
  const edit = button(t('Change my choices', 'আমার পছন্দ বদলান'), { secondary: true });
  const submit = button(t('Submit my ballot', 'ভোট জমা দিন'));
  const status = feedback();
  edit.addEventListener('click', () => {
    ballotMode = 'choose';
    render({ focus: true });
  });
  submit.addEventListener('click', async () => {
    submit.disabled = true;
    edit.disabled = true;
    busy = true;
    try {
      const result = await api('/ballot', { selections: ballotSelections });
      receipt = result.receipt;
      sessionRole = 'receipt';
      ballotSelections = null;
      ballotConsent = false;
      ballotMode = 'choose';
      render({ focus: true });
    } catch (error) {
      const next = await api('/session').catch(() => null);
      if (next?.role === 'receipt') {
        sessionRole = next.role;
        ballotSelections = null;
        ballotConsent = false;
        ballotMode = 'choose';
        render({ focus: true });
      } else {
        showFeedback(status, errorMessage(t, error), true);
      }
    } finally {
      busy = false;
      edit.disabled = false;
      submit.disabled = false;
    }
  });
  const list = ballot.positions.map(position => [
    position.name, position.candidates.find(candidate => candidate.id === ballotSelections[position.id])?.name ?? '—',
  ]);
  return [
    heading(t('Review your ballot', 'আপনার ভোট মিলিয়ে দেখুন')),
    card(t('Your choices', 'আপনার পছন্দ'), metrics(list),
      hint(t('Once submitted, your ballot is final.', 'একবার জমা দিলে ভোট আর বদলানো যাবে না।')),
      actions(submit, edit), status),
  ];
}

function voterPage(election, ballot, ballotError) {
  if (receipt || sessionRole === 'receipt') return finishedBallot();
  if (sessionRole === 'voter') {
    if (ballotError) return [heading(t('Voting', 'ভোট দিন')), pageError(ballotError)];
    return ballotMode === 'review' && ballotSelections ? ballotReview(ballot) : ballotPicker(ballot);
  }
  if (sessionRole) {
    return [heading(t('Voter sign-in', 'ভোটারের লগইন')),
      card(t('You are signed in to the committee area', 'আপনি কমিটির পাতায় লগইন করা আছেন'),
        signOutControl(), link(t('Return to the committee', 'কমিটির পাতায় যান'), '#committee', true))];
  }
  const { date, statusLabel } = tools();
  if (election.status !== 'open') {
    return [heading(t('Voting', 'ভোট দিন')), card(statusLabel(election.status),
      link(t('Check election status', 'ভোটের খবর দেখুন'), '#results', true))];
  }
  return [
    heading(t('Voting', 'ভোট দিন'),
      t('Invitation sign-in ends (Berlin)', 'লগইনের সময় শেষ (বার্লিন)') + ' · ' + date(election.invitationClosesAt)),
    node('div', { class: 'official-narrow' }, signInCard('voter')),
  ];
}

function committeePage(admin, observer, results) {
  const controls = {
    refresh: () => loadPage({ focus: true }),
    saved: (message, problem) => loadPage({ focus: true, message, problem }),
    signOut: signOutControl(),
    canReissue: true,
  };
  const locale = tools();
  if (sessionRole === 'admin' && admin) return adminView(t, locale, admin, results, controls);
  if (sessionRole === 'observer' && observer) return observerView(t, locale, observer, results, controls);
  if (sessionRole === 'voter' || sessionRole === 'receipt') {
    return [
      heading(t('Election committee', 'নির্বাচন কমিটি')),
      card(t('You opened this site with a voter invitation', 'আপনি ভোটারের আমন্ত্রণ দিয়ে সাইট খুলেছেন'),
        link(t('Return to the voting page', 'ভোট দেওয়ার পাতায় ফিরুন'), '#vote', true)),
    ];
  }
  const adminButton = button(t('Super admin', 'সুপার অ্যাডমিন'), { secondary: committeeRole !== 'admin' });
  const observerButton = button(t('Observer', 'পর্যবেক্ষক'), { secondary: committeeRole !== 'observer' });
  adminButton.setAttribute('aria-pressed', String(committeeRole === 'admin'));
  observerButton.setAttribute('aria-pressed', String(committeeRole === 'observer'));
  for (const [control, role] of [[adminButton, 'admin'], [observerButton, 'observer']]) {
    control.addEventListener('click', () => {
      committeeRole = role;
      render({ focus: true });
    });
  }
  return [heading(t('Election committee', 'নির্বাচন কমিটি')),
    actions(adminButton, observerButton), node('div', { class: 'official-narrow' }, signInCard(committeeRole))];
}

function render({ focus = false, message = '', problem = false } = {}) {
  const current = route();
  syncShell(current);
  const { election, admin, observer, results, ballot, ballotError, error } = pageData;
  let elements;
  if (error) elements = [heading(navLabels()[current]), pageError(error)];
  else if (!election) elements = [node('p', { class: 'loading', role: 'status' }, t('Loading the election…', 'নির্বাচনের পাতা খুলছে…'))];
  else if (current === 'vote') elements = voterPage(election, ballot, ballotError);
  else if (current === 'results') elements = resultsPage(election, results);
  else if (current === 'committee') elements = committeePage(admin, observer, results);
  else elements = home(election);
  const page = node('div', { class: 'official-page' }, elements);
  if (message) {
    const status = feedback();
    showFeedback(status, message, problem);
    page.insertBefore(status, page.children[1] ?? null);
  }
  main.replaceChildren(page);
  if (focus) main.querySelector('#page-title')?.focus();
}

async function loadPage(options = {}) {
  const pending = ++generation;
  const current = route();
  busy = true;
  let next;
  let role = sessionRole;
  try {
    const [election, session] = await Promise.all([api('/election'), api('/session')]);
    role = session.role;
    next = { election };
    if (current === 'vote' && role === 'voter') {
      try {
        next.ballot = await api('/ballot');
      } catch (error) {
        next.ballotError = error;
      }
    }
    if (current === 'committee' && (role === 'admin' || role === 'observer')) {
      next[role] = await api('/' + role);
      if (['closed', 'certified'].includes(next[role].election.status)) {
        next.results = await api('/' + role + '/results').catch(() => undefined);
      }
    }
    if (current === 'results' && election.status === 'certified') next.results = await api('/results');
  } catch (error) {
    next = { error };
  }
  if (pending !== generation) return;
  busy = false;
  pageData = next;
  sessionRole = role;
  render(options);
}

languageControls.querySelectorAll('button').forEach(control => {
  control.addEventListener('click', () => {
    if (language === control.dataset.language) return;
    language = control.dataset.language;
    try { sessionStorage.setItem(languageKey, language); } catch { /* Optional preference. */ }
    render();
  });
});
window.addEventListener('hashchange', () => {
  if (window.location.hash === '#observer') committeeRole = 'observer';
  pageData = {};
  render();
  void loadPage({ focus: true });
});
document.querySelector('#skip').addEventListener('click', event => {
  event.preventDefault();
  main.focus();
});

setInterval(async () => {
  const current = route();
  if (document.hidden || busy || (current !== 'home' && current !== 'results') || !pageData.election) return;
  const pending = generation;
  try {
    const updated = await api('/election');
    if (pending !== generation || current !== route()) return;
    const previous = pageData.election;
    if (updated.status !== previous.status || updated.title !== previous.title) {
      await loadPage();
    } else if (updated.ballotsCast !== previous.ballotsCast || updated.eligible !== previous.eligible) {
      pageData.election = updated;
      const live = main.querySelector('.official-metrics');
      live?.replaceWith(metrics(statusItems(updated)));
    }
  } catch {
    // Keep the last successfully loaded turnout while connectivity returns.
  }
}, 45000);

if (window.location.hash === '#observer') committeeRole = 'observer';
render();
void loadPage();
