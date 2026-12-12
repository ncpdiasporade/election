import { ballotFromRows, election, sampleSetup } from './data.mjs';
import { renderCommittee } from './committee.mjs';
import { animateRoute } from './motion.mjs';
import { createElectionClock, DEFAULT_VOTING_MINUTES, INVITATION_MINUTES } from './timing.mjs';
import { createVoterFlow } from './voter.mjs';

const main = document.querySelector('#content');
const header = document.querySelector('#site-header');
const footer = document.querySelector('#site-footer');
const notice = document.querySelector('#rehearsal-notice');
const skipLink = document.querySelector('.skip-link');

const routes = new Set(['home', 'candidates', 'rules', 'help', 'vote', 'results', 'live', 'committee']);
const portalPath = new URL('./', import.meta.url).pathname;
const officialPortalPath = new URL('../', import.meta.url).pathname;
const livePath = `${portalPath}live/`;
const chapterMark = `${portalPath}assets/chapter-mark.png`;
const julyIllustration = `${portalPath}assets/july-hero-illustration`;
const emptySetup = () => ({ voters: [], candidates: [], observers: [] });
let language = document.documentElement.lang === 'bn' ? 'bn' : 'en';
try {
  const preferred = sessionStorage.getItem('ncpda-election-language') ?? localStorage.getItem('ncpda-language');
  if (preferred === 'en' || preferred === 'bn') language = preferred;
} catch {
  // Testing still works when storage is disabled.
}

let clock = createElectionClock();
let isSuperAdmin = false;
let setup = emptySetup();
let invitations = [];
let signedInVoter = null;
let boundaryTimer;
let tally = new Map();
let acceptedCount = 0;
let voter = newVoter();

function t(en, bn) {
  return language === 'bn' ? bn : en;
}

function localized(value) {
  return value[language];
}

function safeText(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function route() {
  const requested = window.location.hash.slice(1);
  if (routes.has(requested)) return requested;
  return window.location.pathname === livePath ? 'live' : 'home';
}

function show(next) {
  if (!routes.has(next)) return;
  if (next !== route()) {
    window.history.pushState(null, '', pageHref(next));
    render();
    focusMain();
  } else {
    render();
  }
}

function pageHref(next) {
  return next === 'live' ? livePath : `${portalPath}#${next}`;
}

function getContests() {
  return ballotFromRows(setup.candidates);
}

function nextInvitation() {
  return invitations.find(({ username }) => !clock.isInvitationUsed(username));
}

function newVoter() {
  return createVoterFlow({
    show,
    t,
    getStatus: () => clock.read().status,
    getContests,
    hasNextInvitation() {
      const { observedAt, inviteExpiresAt } = clock.read();
      return observedAt < inviteExpiresAt && Boolean(nextInvitation());
    },
    getInvitation() {
      const invitation = nextInvitation();
      return invitation ? { ...invitation, expiresAt: clock.read().inviteExpiresAt } : null;
    },
    redeemInvitation(username, password) {
      if (!invitations.some(invitation => invitation.username === username && invitation.password === password)) return 'invalid';
      const outcome = clock.redeemInvitation(username);
      if (outcome === 'accepted') signedInVoter = username;
      return outcome;
    },
    onAccepted(candidateIds) {
      const contests = getContests();
      if (signedInVoter === null || !Array.isArray(candidateIds) || candidateIds.length !== contests.length ||
          !contests.every((contest, index) => contest.candidates.some(({ id }) => id === candidateIds[index])) ||
          !clock.acceptBallot(signedInVoter)) return false;
      candidateIds.forEach(id => tally.set(id, (tally.get(id) ?? 0) + 1));
      signedInVoter = null;
      acceptedCount += 1;
      return true;
    },
  });
}

function getTally() {
  return getContests().flatMap(contest => contest.candidates.map(candidate => ({
    ...candidate, position: contest.label, votes: tally.get(candidate.id) ?? 0,
  })));
}

function canEditSetup() {
  return isSuperAdmin && clock.read().status === 'upcoming';
}

function setRoster(kind, rows) {
  if (!canEditSetup() || !['voters', 'candidates'].includes(kind)) return false;
  setup = { ...setup, [kind]: rows };
  render();
  return true;
}

function setObservers(emails) {
  if (!canEditSetup() || !Array.isArray(emails)) return false;
  const normalized = emails.map(email => email.trim().toLowerCase());
  if (normalized.length < 3 || normalized.length > 5 || new Set(normalized).size !== normalized.length ||
      !normalized.every(email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return false;
  setup = { ...setup, observers: normalized };
  render();
  return true;
}

function loadSamples() {
  if (!canEditSetup()) return;
  setup = structuredClone(sampleSetup);
  render();
}

function canStart() {
  return canEditSetup() && setup.voters.length > 0 && setup.candidates.length > 0 && setup.observers.length >= 3;
}

function resetDemo() {
  if (!isSuperAdmin) return;
  clock = createElectionClock();
  setup = emptySetup();
  invitations = [];
  signedInVoter = null;
  tally = new Map();
  acceptedCount = 0;
  voter = newVoter();
  render();
  focusMain();
}

function setSuperAdmin(active) {
  isSuperAdmin = active === true;
  render();
  focusMain();
}

function setStatus(next, minutes) {
  if (!isSuperAdmin) return;
  if (next === 'open') {
    if (!canStart() || !clock.start(minutes)) return;
    invitations = setup.voters.map((_, index) => ({
      username: index === 0 ? 'test-voter' : `test-voter-${index + 1}`,
      password: window.crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0'),
    }));
  } else if (next === 'closed') {
    if (!clock.end()) return;
  } else if (next === 'certified') {
    if (!clock.certify()) return;
  } else {
    return;
  }
  render();
  focusMain();
}

function scheduleBoundary() {
  window.clearTimeout(boundaryTimer);
  const timing = clock.read();
  if (timing.status !== 'open') return;
  let next = timing.deadlineAt;
  if (timing.inviteExpiresAt > timing.observedAt) next = Math.min(next, timing.inviteExpiresAt);
  boundaryTimer = window.setTimeout(() => {
    const current = clock.read();
    const invitationExpired = current.observedAt >= current.inviteExpiresAt &&
      route() === 'vote' && main.querySelector('.voter-credentials');
    if (current.status === 'open' && !invitationExpired) {
      scheduleBoundary();
      return;
    }
    const moveFocus = main.contains(document.activeElement);
    render();
    if (moveFocus) (main.querySelector('.voter-heading') ?? main).focus({ preventScroll: true });
  }, Math.min(next - timing.observedAt, 2_147_483_647));
}

function focusMain() {
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function formatDate(value) {
  return new Intl.DateTimeFormat(t('en-GB', 'bn-BD'), {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: election.timeZone,
  }).format(new Date(value));
}

function formatTime(value) {
  return new Intl.DateTimeFormat(t('en-GB', 'bn-BD'), {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: election.timeZone,
  }).format(new Date(value));
}

function number(value) {
  return new Intl.NumberFormat(t('en-GB', 'bn-BD')).format(value);
}

function statusLabel(status) {
  return {
    upcoming: t('Voting has not opened', 'ভোট এখনো শুরু হয়নি'),
    open: t('Voting open', 'ভোট চলছে'),
    closed: t('Voting closed', 'ভোট শেষ'),
    certified: t('Results published', 'ফলাফল প্রকাশিত'),
  }[status];
}

function renderChrome(current) {
  const navigation = [
    ['home', t('Home', 'শুরু')],
    ['candidates', t('Candidates', 'প্রার্থী')],
    ['live', t('Live count', 'ভোটের হিসাব')],
    ['help', t('Help', 'সহায়তা')],
  ];
  document.documentElement.lang = language;
  document.title = t('Election Portal | NCP Diaspora Alliance Germany',
    'নির্বাচন পোর্টাল | এনসিপি ডায়াসপোরা অ্যালায়েন্স জার্মানি');
  skipLink.textContent = t('Skip to content', 'মূল বিষয়বস্তুতে যান');

  header.innerHTML = `
    <div class="shell header-layout">
      <a class="brand" href="${pageHref('home')}" aria-label="${localized(election.chapter)}">
        <img src="${chapterMark}" width="48" height="48" alt="">
        <span><strong class="brand-wide">${localized(election.chapter)}</strong>
          <strong class="brand-short">${t('NCPDA Germany', 'এনসিপিডিএ জার্মানি')}</strong>
          <small>${t('Election portal', 'নির্বাচন পোর্টাল')}</small></span>
      </a>
      <nav class="site-nav" aria-label="${t('Main navigation', 'প্রধান নেভিগেশন')}">
        ${navigation.map(([id, label]) => `<a href="${pageHref(id)}"${current === id ? ' aria-current="page"' : ''}>${label}</a>`).join('')}
      </nav>
      <div class="language-switch" role="group" aria-label="${t('Language', 'ভাষা')}">
        <button type="button" lang="en" data-language="en" aria-pressed="${language === 'en'}">English</button>
        <button type="button" lang="bn" data-language="bn" aria-pressed="${language === 'bn'}">বাংলা</button>
      </div>
    </div>`;
  header.querySelectorAll('[data-language]').forEach(button => {
    button.addEventListener('click', () => {
      language = button.dataset.language;
      try {
        sessionStorage.setItem('ncpda-election-language', language);
      } catch {
        // Language still changes for the current page.
      }
      render();
      header.querySelector(`[data-language="${language}"]`)?.focus({ preventScroll: true });
    });
  });
  notice.innerHTML = `
    <div class="shell notice-content">
      <p><strong class="test-environment-label">${t('Practice election', 'অনুশীলনের ভোট')}</strong>
        <span>${t('Use sample data in one browser tab. Email delivery is off.', 'একই ট্যাবে নমুনা তথ্য দিয়ে পরীক্ষা করুন। এখান থেকে ইমেইল যায় না।')}</span></p>
      <a href="${pageHref('committee')}"${current === 'committee' ? ' aria-current="page"' : ''}>
        ${t('Admin & observers', 'অ্যাডমিন ও পর্যবেক্ষক')} <span aria-hidden="true">→</span>
      </a>
    </div>`;
  footer.innerHTML = `
    <div class="shell footer-layout">
      <div class="footer-brand"><img src="${chapterMark}" width="38" height="38" alt="">
        <span>${localized(election.chapter)}</span></div>
      <a href="${officialPortalPath}">${t('Election portal', 'নির্বাচন পোর্টাল')} <span aria-hidden="true">↗</span></a>
    </div>`;
}

function statusMark(status) {
  return `<span class="status-mark status-${status}"><span aria-hidden="true"></span>${statusLabel(status)}</span>`;
}

function calendarItem(label, date, isCurrent) {
  return `<li${isCurrent ? ' aria-current="step"' : ''}>
    <span class="calendar-dot" aria-hidden="true"></span>
    <div><strong>${label}</strong>
      <time datetime="${new Date(date).toISOString()}">${formatDate(date)} <span aria-hidden="true">·</span> ${formatTime(date)}</time>
    </div>
  </li>`;
}

function julyBackdrop() {
  return `<img class="july-backdrop" src="${julyIllustration}-720.webp"
    srcset="${julyIllustration}-720.webp 720w, ${julyIllustration}-1440.webp 1440w"
    sizes="(max-width: 760px) calc(100vw - 36px), (max-width: 1184px) calc(100vw - 64px), 1120px"
    width="720" height="360" alt="" aria-hidden="true" fetchpriority="high" data-motion-story>`;
}

function julyLinks() {
  return `<div class="july-links">
    <a class="july-archive-link" href="https://ncpdagermany.de/july-uprising/">${t('Explore the July Uprising archive', 'জুলাই গণঅভ্যুত্থানের আর্কাইভ দেখুন')} <span aria-hidden="true">↗</span></a>
    <details class="july-credits">
      <summary>${t('Illustration credit', 'ইলাস্ট্রেশনের ক্রেডিট')}</summary>
      <p>${t('AI-assisted illustration of the Central Shaheed Minar gathering in Dhaka on 2 August 2024.',
        '২০২৪ সালের ২ আগস্ট ঢাকার কেন্দ্রীয় শহীদ মিনারের জমায়েত নিয়ে এআই দিয়ে তৈরি ইলাস্ট্রেশন।')}
        ${t('Adapted from a photo by', 'ছবি থেকে আঁকা হয়েছে। ছবি তুলেছেন')}
        <a href="https://commons.wikimedia.org/wiki/File:Protest_in_Bangladesh_07.jpg">Nahidhasan027</a>.
        <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license">CC BY-SA 4.0</a>.
      </p>
    </details>
  </div>`;
}

function home() {
  const { status, startedAt, deadlineAt, endedAt, closeReason } = clock.read();
  const content = {
    upcoming: ['committee', t('Set up a test election', 'পরীক্ষার জন্য ভোট সেটআপ করুন'),
      t('Set up a test election, cast a ballot and check the count in this browser.',
        'পরীক্ষার জন্য ভোট সেটআপ করুন, ভোট দিন আর একই ট্যাবে হিসাব দেখুন।')],
    open: ['vote', voter.isAccepted() ? t('View receipt', 'ভোটের রসিদ দেখুন') : t('Sign in to vote', 'ভোট দিতে লগইন করুন'),
      t('Use your test invitation to sign in, choose one person per position and submit your ballot.',
        'পরীক্ষার আমন্ত্রণ দিয়ে লগইন করুন, প্রতি পদে একজনকে বেছে নিন আর ভোট জমা দিন।')],
    closed: ['live', t('See the count', 'ভোটের হিসাব দেখুন'),
      t('Voting has ended. The committee can check the tally and publish the result.',
        'ভোট শেষ। এবার কমিটি হিসাব মিলিয়ে ফল প্রকাশ করতে পারবে।')],
    certified: ['live', t('View results', 'ফল দেখুন'),
      t('The test results are ready. See the count for each position.',
        'পরীক্ষার ফল প্রকাশ হয়েছে। কোন পদে কে কত ভোট পেয়েছেন, দেখুন।')],
  };
  const [destination, label, description] = content[status];
  return `
    <div class="shell home-layout">
      <section class="hero hero-with-july" aria-labelledby="election-title">
        ${julyBackdrop()}
        <div class="hero-copy">
          ${statusMark(status)}
          <h1 id="election-title">${localized(election.name)}</h1>
          <p>${description}</p>
          <div class="hero-actions">
            <a class="button button-hero" href="${pageHref(destination)}">${label} <span aria-hidden="true">→</span></a>
            ${destination === 'live' ? '' : `<a class="hero-live-link" href="${livePath}">${t('Live count', 'ভোটের হিসাব')} <span aria-hidden="true">↗</span></a>`}
          </div>
        </div>
      </section>
      <div class="home-overview">
        <section class="calendar-panel" aria-labelledby="calendar-title">
          <h2 id="calendar-title">${t('Voting window', 'ভোটের সময়')}</h2>
          <p class="calendar-zone">${t('Berlin time', 'বার্লিন সময়')}</p>
          ${startedAt === null ? `<div class="calendar-preview">
            <p>${t('The super admin starts voting.', 'সুপার অ্যাডমিন ভোট চালু করবেন।')}</p>
            <p>${t('Default duration', 'সাধারণত ভোট চলবে')} <strong>${number(DEFAULT_VOTING_MINUTES)} ${t('minutes', 'মিনিট')}</strong></p>
          </div>` : `<ol class="calendar-list">
            ${calendarItem(t('Voting opened', 'ভোট শুরু হয়েছে'), startedAt, false)}
            ${calendarItem(t('Scheduled cutoff', 'ভোট শেষের সময়'), deadlineAt, status === 'open')}
            ${endedAt === null ? '' : calendarItem(closeReason === 'manual'
              ? t('Closed by the super admin', 'সুপার অ্যাডমিন ভোট বন্ধ করেছেন')
              : t('Closed at the deadline', 'সময় শেষ হওয়ায় ভোট বন্ধ হয়েছে'), endedAt, false)}
          </ol>`}
        </section>
        <section class="home-resources" aria-labelledby="resources-title">
          <h2 id="resources-title">${t('Election information', 'নির্বাচনের তথ্য')}</h2>
          <div class="resource-grid">
            ${resource('candidates', 'people', t('Meet the candidates', 'প্রার্থীদের দেখুন'),
              t('See who is running for each position.', 'কোন পদে কে প্রার্থী, দেখুন।'))}
            ${resource('rules', 'document', t('Read the election rules', 'ভোটের নিয়ম পড়ুন'),
              t('Check the voting time and who can see your choice.', 'ভোটের সময় আর আপনার পছন্দ কে দেখতে পাবেন, জেনে নিন।'))}
            ${resource('help', 'help', t('Get voting help', 'ভোট দিতে সাহায্য লাগবে?'),
              t('Find help with invitations and your receipt.', 'আমন্ত্রণ আর ভোট জমা নিয়ে সাধারণ প্রশ্নের উত্তর।'))}
          </div>
        </section>
      </div>
      ${julyLinks()}
    </div>`;
}

function resource(url, icon, title, copy) {
  return `<a class="resource" href="${pageHref(url)}">
    <span class="resource-icon icon-${icon}" aria-hidden="true">${icon === 'help' ? '?' : ''}</span>
    <div><h3>${title}</h3><p>${copy}</p></div>
    <span class="resource-arrow" aria-hidden="true">→</span>
  </a>`;
}

function pageIntro(title, copy) {
  return `<a class="back-link" href="${pageHref('home')}"><span aria-hidden="true">←</span> ${t('Election home', 'শুরুর পাতায় ফিরুন')}</a>
    <header class="page-intro"><h1>${title}</h1><p>${copy}</p></header>`;
}

function contestCards(contests, showVotes) {
  return contests.map(contest => `<section class="live-contest">
    <h2>${safeText(localized(contest.label))}</h2>
    <div class="live-cards">
      ${contest.candidates.map(candidate => {
        const votes = tally.get(candidate.id) ?? 0;
        return `<article class="live-candidate">
          <div class="live-candidate-box">${showVotes
            ? `<strong>${number(votes)}</strong><span>${t(votes === 1 ? 'vote' : 'votes', 'ভোট')}</span>`
            : `<span>${t('Candidate', 'প্রার্থী')}</span>`}</div>
          <h3>${safeText(localized(candidate.name))}</h3>
        </article>`;
      }).join('')}
    </div>
  </section>`).join('');
}

function candidatePage() {
  const contests = getContests();
  const { status } = clock.read();
  return `<section class="shell interior">
    ${pageIntro(t('Candidates by position', 'কোন পদে কে প্রার্থী'), t('View the candidates listed for this test election.',
      'এই পরীক্ষার ভোটে কোন পদে কে প্রার্থী, দেখুন।'))}
    ${contests.length ? contestCards(contests, false)
      : `<p class="inline-note">${t('Load a test candidate list from the admin workspace.', 'অ্যাডমিন পাতা থেকে পরীক্ষার প্রার্থী তালিকা যোগ করুন।')}</p>`}
    ${status === 'open' ? `<a class="button button-primary interior-action" href="${pageHref('vote')}">${t('Sign in to vote', 'ভোট দিতে লগইন করুন')} <span aria-hidden="true">→</span></a>` : ''}
  </section>`;
}

function rulesPage() {
  const sections = [
    [t('Who can vote', 'কারা ভোট দিতে পারবেন'), t(
      'Each person on the voter list gets one invitation and can cast one ballot. This test uses sample voters.',
      'তালিকায় থাকা প্রত্যেকে একটি আমন্ত্রণ পাবেন আর একবার ভোট দিতে পারবেন। এই পরীক্ষায় নমুনা ভোটার ব্যবহার করা হয়েছে।')],
    [t('How to vote', 'যেভাবে ভোট দেবেন'), t(
      'Choose one person per position, agree to the notice, then check your choices and submit. To try another sample vote in this tab, use the next invitation from your receipt.',
      'প্রতি পদে একজনকে বেছে নিন। সম্মতি দিয়ে পছন্দগুলো মিলিয়ে ভোট জমা দিন। আরেকটি নমুনা ভোট দিতে রসিদের পাতা থেকে পরের আমন্ত্রণ ব্যবহার করুন।')],
    [t('Voting and sign-in deadlines', 'ভোট দেওয়া ও লগইনের সময়'), t(
      `Voting lasts ${DEFAULT_VOTING_MINUTES} minutes by default. The super admin can close it early. The invitation works once within ${INVITATION_MINUTES} minutes. Once signed in, you can vote until the polls close.`,
      `সাধারণত ভোট চলবে ${number(DEFAULT_VOTING_MINUTES)} মিনিট। সুপার অ্যাডমিন চাইলে আগেই ভোট বন্ধ করতে পারবেন। আমন্ত্রণ দেওয়ার পর ${number(INVITATION_MINUTES)} মিনিটের মধ্যে একবার লগইন করা যাবে। লগইন হয়ে গেলে ভোট বন্ধ হওয়ার আগ পর্যন্ত ভোট দিতে পারবেন।`)],
    [t('Who sees your choice', 'আপনার ভোট কে দেখতে পাবেন?'), t(
      'In the planned election, only the super admin receives your name and choices by email. This test sends no email and keeps only test totals in memory.',
      'আসল নির্বাচনে আপনার নাম আর আপনি কাকে ভোট দেন, শুধু সুপার অ্যাডমিন ইমেইলে পাবেন। এই পরীক্ষায় ইমেইল যায় না। ভোটের মোট হিসাব শুধু এই ট্যাবে থাকে।')],
    [t('When results appear', 'ফল কখন দেখবেন?'), t(
      'The live page shows the sample count. The count becomes final once the super admin checks and publishes it.',
      'ভোটের হিসাব পাতায় পরীক্ষার ভোট দেখা যায়। সুপার অ্যাডমিন হিসাব মিলিয়ে প্রকাশ করলে সেটাই পরীক্ষার চূড়ান্ত ফল।')],
  ];
  return `<section class="shell interior">
    ${pageIntro(t('Election rules', 'ভোটের নিয়ম'), t('How the online test works.', 'অনলাইনে পরীক্ষার ভোট কীভাবে চলে, দেখে নিন।'))}
    <div class="reading-list">
      ${sections.map(([title, copy]) => `<section><h2>${title}</h2><p>${copy}</p></section>`).join('')}
    </div>
  </section>`;
}

function helpPage() {
  const items = [
    [t('Where is my invitation?', 'আমন্ত্রণ কোথায় পাব?'), t(
      'Once voting opens, choose “Use test invitation” on the voting page to fill in the sample username and password.',
      'ভোট চালু হলে ভোটের পাতায় “পরীক্ষার আমন্ত্রণ ব্যবহার করুন” চাপুন। নমুনা ইউজারনেম ও পাসওয়ার্ড নিজে থেকেই বসে যাবে।')],
    [t('How do I know my vote went through?', 'আমার ভোট জমা হয়েছে কি না বুঝব কীভাবে?'), t(
      'You will see a receipt after submitting. You can reopen it from the home page while this tab stays open.',
      'ভোট জমা হলে রসিদ দেখাবে। এই ট্যাব খোলা থাকলে শুরুর পাতা থেকে রসিদটা আবার দেখতে পারবেন।')],
    [t('How do I change language?', 'ভাষা কীভাবে বদলাব?'), t(
      'Choose English or বাংলা in the header. Your current step and choices stay the same.',
      'ওপর থেকে English বা বাংলা বেছে নিন। এতে আপনার পছন্দ বা ভোটের ধাপ বদলাবে না।')],
    [t('Can I try the full process again?', 'পুরো পরীক্ষা আবার চালাতে পারব?'), t(
      'Open the admin workspace and select Reset test election. Refreshing also clears the test in this tab.',
      'অ্যাডমিন পাতায় গিয়ে পরীক্ষার ভোট আবার শুরু করুন। পাতা রিফ্রেশ করলেও এই ট্যাবের পরীক্ষা মুছে যাবে।')],
  ];
  return `<section class="shell interior">
    ${pageIntro(t('Voting help', 'ভোট দিতে সাহায্য'), t('Common questions about testing the portal.', 'পোর্টাল পরীক্ষা করার সময় যেসব প্রশ্ন আসতে পারে।'))}
    <div class="faq-list">
      ${items.map(([question, answer]) => `<details><summary>${question}</summary><p>${answer}</p></details>`).join('')}
    </div>
  </section>`;
}

function livePage(resultsOnly = false) {
  const { status, startedAt, deadlineAt, endedAt, closeReason } = clock.read();
  const contests = getContests();
  const total = setup.voters.length;
  const showResults = status === 'certified';
  if (resultsOnly && !showResults) {
    return `<section class="shell interior">
      ${pageIntro(t('Election results', 'ভোটের ফল'), t(
        'The final test results appear here after the super admin checks and publishes them.',
        'সুপার অ্যাডমিন হিসাব মিলিয়ে প্রকাশ করলে এখানে চূড়ান্ত ফল দেখা যাবে।'))}
      <a class="button button-secondary" href="${livePath}">${t('See live count', 'ভোটের হিসাব দেখুন')}</a>
    </section>`;
  }

  return `<section class="shell interior">
    ${pageIntro(showResults ? t('Final test results', 'পরীক্ষার চূড়ান্ত ফল') : t('Live count', 'ভোটের হিসাব'),
      t('Sample totals for this tab.', 'এই ট্যাবের নমুনা ভোটের হিসাব।'))}
    <div class="live-layout">
      <div class="live-contests">
        ${contests.length ? contestCards(contests, status !== 'upcoming')
          : `<p class="inline-note">${t('Candidates appear after a test list is loaded.', 'নমুনা তালিকা যোগ করলে প্রার্থীদের দেখা যাবে।')}</p>`}
      </div>
      <aside class="live-summary" aria-labelledby="turnout-heading">
        ${statusMark(status)}
        <h2 id="turnout-heading">${t('Total turnout', 'মোট ভোট পড়েছে')}</h2>
        <p class="turnout-count"><strong>${number(ballotCount())}</strong><span> / ${number(total)}</span></p>
        ${total === 0 ? '' : `<meter min="0" max="${total}" value="${ballotCount()}" aria-label="${t('Turnout', 'মোট ভোট')}"></meter>`}
        ${startedAt === null ? '' : `<ol class="calendar-list">
          ${calendarItem(t('Voting started', 'ভোট শুরু'), startedAt, false)}
          ${calendarItem(t('Scheduled cutoff', 'ভোট শেষের সময়'), deadlineAt, status === 'open')}
          ${endedAt === null ? '' : calendarItem(closeReason === 'manual'
            ? t('Closed by super admin', 'সুপার অ্যাডমিন ভোট বন্ধ করেছেন')
            : t('Closed at the deadline', 'সময় শেষ হওয়ায় ভোট বন্ধ হয়েছে'), endedAt, false)}
        </ol>`}
        <p class="live-summary-note">${showResults
          ? t('The test results have been published.', 'পরীক্ষার ফল প্রকাশ হয়েছে।')
          : t('These totals are from this browser tab. Results are final once published.', 'এই হিসাব শুধু এই ট্যাবের। ফল প্রকাশ হলে চূড়ান্ত হিসাব দেখা যাবে।')}</p>
      </aside>
    </div>
  </section>`;
}

function ballotCount() {
  return acceptedCount;
}

function render() {
  scheduleBoundary();
  const current = route();
  renderChrome(current);
  if (current === 'vote') {
    voter.render(main);
  } else if (current === 'committee') {
    renderCommittee(main, {
      t, getStatus: () => clock.read().status, getTiming: () => clock.read(),
      isSuperAdmin: () => isSuperAdmin, setSuperAdmin, setStatus, getDemoBallots: ballotCount, getTally, resetDemo,
      getSetup: () => setup, setRoster, setObservers, loadSamples, canStart,
    });
  } else {
    const pages = { home, candidates: candidatePage, rules: rulesPage, help: helpPage, live: livePage,
      results: () => livePage(true) };
    main.innerHTML = pages[current]();
  }
  animateRoute(main, current, clock.read().status);
}

function renderHistoryChange() {
  render();
  focusMain();
}
window.addEventListener('popstate', renderHistoryChange);
window.addEventListener('hashchange', renderHistoryChange);
document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
      !(event.target instanceof Element)) return;
  const link = event.target.closest('a[href]');
  if (!link || link.target || link.hasAttribute('download')) return;
  const url = new URL(link.href);
  if (url.origin !== window.location.origin) return;
  const target = url.pathname === livePath && !url.hash ? 'live' : url.hash.slice(1);
  if ((url.pathname !== portalPath && url.pathname !== livePath) || !routes.has(target)) return;
  event.preventDefault();
  show(target);
});
skipLink.addEventListener('click', event => {
  event.preventDefault();
  focusMain();
});

render();
