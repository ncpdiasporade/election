import {
  actions, api, button, card, errorMessage, feedback, field, heading, hint, link, metrics,
  node, resultsView, showFeedback, table,
} from './view.mjs';

const rosterPreviews = new Map();

export function clearRosterPreviews() {
  rosterPreviews.clear();
}

function bindForm(form, submit, message, t, perform) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      await perform(new FormData(form));
    } catch (error) {
      showFeedback(message, errorMessage(t, error), true);
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}

function setupForm(t, election, locked, saved, nextElection = false) {
  const [title] = field(t('Election name', 'নির্বাচনের নাম'), {
    name: 'title', required: true, maxlength: 150, disabled: locked,
  }, election.title ?? '');
  const [duration] = field(t('Voting duration in minutes', 'কত মিনিট ভোট চলবে'), {
    name: 'durationMinutes', type: 'number', min: 10, max: 1440, step: 1, required: true, disabled: locked,
  }, election.durationMinutes ?? 30);
  const submitLabel = nextElection ? t('Create next election', 'পরের নির্বাচন তৈরি করুন') : t('Save election settings', 'নির্বাচনের সেটিংস সেভ করুন');
  const submit = button(submitLabel, { type: 'submit', disabled: locked });
  const message = feedback();
  const confirm = nextElection
    ? node('label', { class: 'official-choice' }, node('input', { type: 'checkbox', required: true }),
      t('I am ready for the public page to show the new election’s status.',
        'সবার জন্য থাকা পাতায় নতুন নির্বাচনের খবর দেখানোর জন্য আমি প্রস্তুত।'))
    : null;
  const form = node('form', { class: 'official-form' }, title, duration, confirm, submit, message);
  return bindForm(form, submit, message, t, async data => {
    await api('/admin/election', {
      title: data.get('title').trim(),
      durationMinutes: Number(data.get('durationMinutes')),
    });
    if (nextElection) clearRosterPreviews();
    await saved(t('Election settings saved.', 'নির্বাচনের সেটিংস সেভ হয়েছে।'));
  });
}

function rosterDescription(t, kind) {
  if (kind === 'voters') {
    return {
      heading: t('Voter list', 'ভোটার তালিকা'),
      columns: ['First name', 'Last name', 'Mobile', 'Email'],
      headers: [t('First name', 'নামের প্রথম অংশ'), t('Last name', 'নামের শেষ অংশ'), t('Mobile', 'মোবাইল'), t('Email', 'ইমেইল')],
      keys: ['firstName', 'lastName', 'mobile', 'email'],
    };
  }
  return {
    heading: t('Candidate list', 'প্রার্থী তালিকা'),
    columns: ['Name', 'Position', 'Mobile'],
    headers: [t('Name', 'নাম'), t('Position', 'পদ'), t('Mobile', 'মোবাইল')],
    keys: ['name', 'position', 'mobile'],
  };
}

function rosterImportMessage(t, error, number) {
  const message = {
    'too-large': t('Use a PDF up to 5 MB, 40 pages and 1,000 people.', 'পিডিএফ ৫ এমবি, ৪০ পৃষ্ঠা আর ১,০০০ জনের মধ্যে রাখুন।'),
    scanned: t('Use a text PDF. Export the list from a spreadsheet so names can be selected.', 'যে পিডিএফ থেকে লেখা কপি করা যায়, সেটা দিন। স্প্রেডশিট থেকে পিডিএফ বানাতে পারেন।'),
    'missing-header': t('Use the sample file’s column headers on every page.', 'নমুনা ফাইলের মতো কলামের নাম প্রতি পৃষ্ঠায় দিন।'),
    encrypted: t('Use a PDF that opens without a password.', 'পাসওয়ার্ড ছাড়া খোলে এমন পিডিএফ দিন।'),
    empty: t('The PDF is empty.', 'পিডিএফে কোনো তথ্য নেই।'),
    duplicate: t('A record appears more than once.', 'একই তথ্য একাধিকবার আছে।'),
    'invalid-row': t('One of the rows has missing or invalid details.', 'একটি লাইনের তথ্য অসম্পূর্ণ বা ভুল আছে।'),
  }[error?.code] ?? t('We could not read this PDF. Compare it with the sample file.', 'এই পিডিএফটি পড়া যায়নি। নমুনা ফাইলের সাথে মিলিয়ে দেখুন।');
  if (!Number.isInteger(error?.row)) return message;
  return message + ' ' + t('Row ' + number(error.row) + '.', number(error.row) + ' নম্বর লাইন।');
}

function rosterSection(t, tools, kind, current, locked, saved) {
  const { number } = tools;
  const { heading: title, columns, headers, keys } = rosterDescription(t, kind);
  const message = feedback();
  const [fileLabel, file] = field(t('Choose a PDF', 'পিডিএফ বেছে নিন'), {
    type: 'file', name: 'file', required: true, accept: '.pdf,application/pdf',
  });
  const input = button(t('Review PDF', 'পিডিএফ দেখে নিন'), { type: 'submit' });
  const form = node('form', { class: 'official-form' }, fileLabel, input, message);
  bindForm(form, input, message, t, async () => {
    try {
      const { importRoster } = await import('../practice/rosters.mjs');
      rosterPreviews.set(kind, await importRoster(file.files[0], kind));
      await saved('');
    } catch (error) {
      showFeedback(message, rosterImportMessage(t, error, number), true);
    }
  });
  const review = rosterPreviews.get(kind);
  let reviewPanel;
  if (!locked && review) {
    const save = button(t('Save this list', 'এই তালিকা সেভ করুন'));
    const discard = button(t('Clear preview', 'প্রিভিউ বন্ধ করুন'), { secondary: true });
    const saveMessage = feedback();
    reviewPanel = node('div', { class: 'official-form' },
      hint(t('Review all ' + number(review.length) + ' rows before replacing the current list.',
        'পুরোনো তালিকা বদলানোর আগে ' + number(review.length) + 'টি লাইন দেখে নিন।')),
      table(headers, review.map(record => keys.map(key => record[key])), title),
      actions(save, discard), saveMessage);
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        await api('/admin/' + kind, { [kind]: review });
        rosterPreviews.delete(kind);
        await saved(t('List saved.', 'তালিকা সেভ হয়েছে।'));
      } catch (error) {
        showFeedback(saveMessage, errorMessage(t, error), true);
      } finally {
        save.disabled = false;
      }
    });
    discard.addEventListener('click', async () => {
      rosterPreviews.delete(kind);
      await saved('');
    });
  }
  const currentLabel = t(number(current.length) + ' saved', number(current.length) + ' জনের তথ্য সেভ আছে');
  return card(title, metrics([[title, number(current.length)]]),
    current.length ? node('details', {}, node('summary', {}, currentLabel),
      table(headers, current.map(record => keys.map(key => record[key])), title)) : null,
    locked ? null : [
      hint(t('Required column headers', 'কলামের নাম') + ' · ' + columns.join(' · ')),
      node('a', { href: '../practice/assets/sample-' + kind + '.pdf', download: true },
        t('Download sample PDF', 'নমুনা পিডিএফ নামান')),
      form, reviewPanel,
    ]);
}

function observerSetup(t, observers, locked, saved) {
  const textarea = node('textarea', { name: 'observers', required: true, maxlength: 1275, disabled: locked,
    autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  textarea.value = observers.map(observer => observer.email).join('\n');
  const submit = button(t('Save observers', 'পর্যবেক্ষকদের সেভ করুন'), { type: 'submit', disabled: locked });
  const message = feedback();
  const form = node('form', { class: 'official-form' },
    node('label', {}, t('Observer email addresses', 'পর্যবেক্ষকদের ইমেইল'), textarea), submit, message);
  bindForm(form, submit, message, t, async () => {
    const emails = textarea.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (emails.length < 3 || emails.length > 5) {
      showFeedback(message, t('Enter 3 to 5 distinct email addresses, one per line.',
        'আলাদা ৩ থেকে ৫টি ইমেইল লিখুন, প্রতি লাইনে একটি।'), true);
      return;
    }
    await api('/admin/observers', { emails });
    await saved(t('Observers saved.', 'পর্যবেক্ষকদের তালিকা সেভ হয়েছে।'));
  });
  return card(t('Observers', 'পর্যবেক্ষক'),
    hint(t('Add 3 to 5 observers. They can follow turnout and review results without changing the election.',
      '৩ থেকে ৫ জন পর্যবেক্ষক যোগ করুন। তাঁরা ভোটের অংশগ্রহণ আর ফল দেখতে পারবেন।')),
    form);
}

function mailProgress(t, tools, result) {
  const { sent, failed, remaining } = result;
  const { number } = tools;
  return t(number(sent) + ' accepted for delivery · ' + number(failed) + ' failed · ' + number(remaining) + ' left',
    number(sent) + 'টি পাঠাতে নেওয়া হয়েছে · ' + number(failed) + 'টি পাঠানো যায়নি · ' + number(remaining) + 'টি বাকি');
}

function buttonAction(label, path, body, t, saved, { disabled = false, secondary = false, danger = false, format } = {}) {
  const control = button(label, { disabled, secondary, danger });
  const message = feedback();
  control.addEventListener('click', async () => {
    control.disabled = true;
    try {
      const result = await api(path, body);
      const text = format ? format(result) : t('Saved.', 'সেভ হয়েছে।');
      await saved(text, Number(result.failed) > 0);
    } catch (error) {
      showFeedback(message, errorMessage(t, error), true);
    } finally {
      control.disabled = false;
    }
  });
  return actions(control, message);
}

function confirmedAction(t, { label, notice, path, disabled, danger = false, saved }) {
  const confirm = node('input', { type: 'checkbox', disabled });
  const control = button(label, { type: 'submit', danger, disabled: true });
  const message = feedback();
  const form = node('form', { class: 'official-form' },
    node('label', { class: 'official-choice' }, confirm, notice), control, message);
  confirm.addEventListener('change', () => { control.disabled = !confirm.checked; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (control.disabled || !confirm.checked) return;
    control.disabled = true;
    try {
      await api(path, {});
      await saved(t('Election status updated.', 'নির্বাচনের অবস্থা বদলেছে।'));
    } catch (error) {
      showFeedback(message, errorMessage(t, error), true);
    } finally {
      control.disabled = !confirm.checked;
    }
  });
  return form;
}

function invitationSetup(t, tools, data, saved) {
  const { number } = tools;
  const rosterReady = data.setupReady;
  const { votersSent, observersSent } = data.invitations;
  return card(t('Email invitations', 'ইমেইলে আমন্ত্রণ'),
    metrics([
      [t('Voter invitations sent', 'ভোটারদের আমন্ত্রণ গেছে'), number(votersSent) + ' / ' + number(data.voters.length)],
      [t('Observer invitations sent', 'পর্যবেক্ষকদের আমন্ত্রণ গেছে'), number(observersSent) + ' / ' + number(data.observers.length)],
    ]),
    hint(t('Check the lists before sending. The lists lock after invitations are sent. Voter sign-in opens when voting starts and lasts 10 minutes.',
      'পাঠানোর আগে তালিকা মিলিয়ে নিন। আমন্ত্রণ পাঠানো হলে তালিকা লক হবে। ভোট শুরু হওয়ার পর ১০ মিনিটের মধ্যে ভোটারদের লগইন করতে হবে।')),
    buttonAction(t('Send next voter invitations', 'পরের ভোটারদের আমন্ত্রণ পাঠান'), '/admin/invitations',
      { role: 'voter' }, t, saved, { disabled: !rosterReady || votersSent >= data.voters.length, format: result => mailProgress(t, tools, result) }),
    buttonAction(t('Send next observer invitations', 'পরের পর্যবেক্ষকদের আমন্ত্রণ পাঠান'), '/admin/invitations',
      { role: 'observer' }, t, saved, { disabled: !rosterReady || observersSent >= data.observers.length, format: result => mailProgress(t, tools, result) }),
    data.setupLocked ? node('details', {}, node('summary', {}, t('Correct a list', 'তালিকা ঠিক করুন')),
      confirmedAction(t, {
        label: t('Reset invitations and unlock lists', 'আমন্ত্রণ বাতিল করে তালিকা খুলুন'),
        notice: t('I understand that all earlier sign-in details will stop working and new invitations must be sent.',
          'আমি বুঝেছি, আগের সব লগইনের তথ্য বাতিল হবে আর নতুন আমন্ত্রণ পাঠাতে হবে।'),
        path: '/admin/reset-draft', danger: true, saved,
      })) : null);
}

function launchSection(t, { election, ready }, saved) {
  if (election.status === 'draft') {
    return card(t('Open voting', 'ভোট চালু করুন'),
      hint(t('Start at the announced time. The server closes sign-in after 10 minutes and voting at the scheduled finish.',
        'জানানো সময়ে ভোট চালু করুন। ১০ মিনিট পর লগইনের সময় শেষ হবে। ঠিক করা সময়ে ভোট বন্ধ হবে।')),
      confirmedAction(t, {
        label: t('Start voting', 'ভোট চালু করুন'),
        notice: t('I checked the election lists and confirmed that invitations were sent.', 'তালিকা মিলিয়েছি আর আমন্ত্রণ পাঠানো হয়েছে দেখে নিয়েছি।'),
        path: '/admin/start', disabled: !ready, saved,
      }));
  }
  if (election.status === 'open') {
    return card(t('Close voting', 'ভোট বন্ধ করুন'),
      hint(t('Voting closes automatically at the scheduled time. Close early only under the committee’s election rules.',
        'ঠিক করা সময়ে ভোট নিজেই বন্ধ হবে। সময়ের আগে বন্ধ করার জন্য কমিটির নিয়ম মেনে চলুন।')),
      confirmedAction(t, {
        label: t('Close voting now', 'এখনই ভোট বন্ধ করুন'), path: '/admin/close', danger: true, saved,
        notice: t('I confirm that voters should no longer be able to submit a ballot.',
          'আমি নিশ্চিত করছি যে এখন থেকে আর ভোট জমা দেওয়া যাবে না।'),
      }));
  }
  return null;
}

function publishedSection(t, tools, { election, reportsPending }, results, saved) {
  if (election.status !== 'closed' && election.status !== 'certified') return null;
  if (!results) return card(t('Review results', 'ফল মিলিয়ে দেখুন'),
    hint(t('The results could not be loaded. Refresh before publishing.', 'ফল খুলছে না। প্রকাশ করার আগে পাতা আবার লোড করুন।')));
  const control = election.status === 'closed'
    ? confirmedAction(t, {
      label: t('Certify and publish results', 'ফল অনুমোদন করে প্রকাশ করুন'), path: '/admin/certify', saved,
      notice: t('I reviewed the results and the committee has agreed to publish them.',
        'ফল মিলিয়ে দেখেছি আর কমিটি ফল প্রকাশে রাজি হয়েছে।'),
    })
    : reportsPending === 0
      ? hint(t('All result reports were accepted for delivery.', 'ফলের সব রিপোর্ট ইমেইলে পাঠানো হয়েছে।'))
      : buttonAction(t('Email result reports', 'ইমেইলে ফল পাঠান'), '/admin/reports', {}, t, saved,
        { format: result => mailProgress(t, tools, result) });
  return card(t('Review results', 'ফল মিলিয়ে দেখুন'),
    resultsView(t, tools, results),
    hint(t('Results reports contain totals by candidate and election details.',
      'ফলের রিপোর্টে প্রার্থী অনুযায়ী ভোটের হিসাব আর নির্বাচনের তথ্য থাকবে।')),
    control);
}

function attendance(t, tools, data, saved, canReissue) {
  const rows = data.voters.map(voter => {
    let recover;
    if (canReissue && !voter.voted) {
      recover = node('details', {}, node('summary', {}, t('Recover sign-in', 'আবার লগইনের সুযোগ দিন')),
        hint(t('Reissuing replaces the earlier sign-in details. Verify the voter’s identity before you continue.',
          'আবার পাঠালে পুরোনো লগইনের তথ্য বাতিল হবে। আগে ভোটারের পরিচয় মিলিয়ে নিন।')),
        buttonAction(t('Send replacement invitation', 'নতুন আমন্ত্রণ পাঠান'), '/admin/reissue',
          { voterId: voter.id }, t, saved, { secondary: true, format: result => mailProgress(t, tools, result) }));
    }
    const status = voter.voted ? t('Ballot submitted', 'ভোট জমা হয়েছে')
      : voter.redeemed ? t('Signed in', 'লগইন করেছেন')
        : voter.invited ? t('Invitation sent', 'আমন্ত্রণ পাঠানো হয়েছে')
          : t('Invitation pending', 'আমন্ত্রণ বাকি');
    return [voter.firstName + ' ' + voter.lastName, voter.email, status, recover];
  });
  return card(t('Voter participation', 'ভোটারদের অংশগ্রহণ'),
    hint(t('This list tracks access to voting. The ballot choices are counted separately.',
      'এই তালিকায় ভোট দেওয়ার অবস্থা দেখা যায়। কে কাকে ভোট দিয়েছেন, তা আলাদা থাকে।')),
    table([t('Voter', 'ভোটার'), t('Email', 'ইমেইল'), t('Status', 'অবস্থা'), t('Help', 'সাহায্য')], rows, t('Voters', 'ভোটার')));
}

function electionFacts(t, tools, election) {
  const { number, date, statusLabel } = tools;
  return metrics([
    [t('Status', 'অবস্থা'), statusLabel(election.status)],
    [t('Eligible voters', 'মোট ভোটার'), number(election.eligible)],
    [t('Ballots received', 'ভোট পড়েছে'), number(election.ballotsCast)],
    [t('Voting ends (Berlin)', 'ভোট শেষ (বার্লিন)'), date(election.closedAt ?? election.closesAt)],
  ]);
}

function auditLog(t, tools, events) {
  const labels = {
    created: t('Election created', 'নির্বাচন তৈরি হয়েছে'),
    'setup-updated': t('Election settings saved', 'নির্বাচনের সেটিংস সেভ হয়েছে'),
    'voters-saved': t('Voter list saved', 'ভোটার তালিকা সেভ হয়েছে'),
    'candidates-saved': t('Candidate list saved', 'প্রার্থী তালিকা সেভ হয়েছে'),
    'observers-saved': t('Observers saved', 'পর্যবেক্ষকদের তালিকা সেভ হয়েছে'),
    'setup-locked': t('Roster locked for invitations', 'আমন্ত্রণ পাঠানোর জন্য তালিকা লক হয়েছে'),
    'setup-reset': t('Invitations reset and roster unlocked', 'আমন্ত্রণ বাতিল হয়েছে আর তালিকা খোলা হয়েছে'),
    'voter-access-reissued': t('Voter access reissued', 'আবার ভোটের আমন্ত্রণ পাঠানো হয়েছে'),
    opened: t('Voting opened', 'ভোট চালু হয়েছে'),
    closed: t('Voting closed', 'ভোট বন্ধ হয়েছে'),
    certified: t('Results published', 'ফল প্রকাশ হয়েছে'),
  };
  return card(t('Election log', 'ভোটের কাজের হিসাব'),
    events.length ? node('ol', { class: 'official-log' }, events.slice(-15).reverse().map(event => {
      const action = String(event.action).replaceAll('_', '-');
      return node('li', {},
        node('strong', {}, labels[action] ?? t('Election update', 'নির্বাচনের কাজ হয়েছে')), ' · ',
        node('time', { datetime: new Date(event.at).toISOString() }, tools.date(event.at)));
    })) : hint(t('No election activity yet.', 'এখনো ভোটের কোনো কাজ হয়নি।')));
}

export function adminView(t, tools, data, results, controls) {
  const { saved, refresh, signOut } = controls;
  const { election, setupLocked: locked } = data;
  const home = election.status === 'unconfigured' || election.status === 'draft';
  const reload = button(t('Refresh status', 'ভোটের খবর আবার দেখুন'), { secondary: true });
  reload.addEventListener('click', refresh);
  return [
    heading(t('Super admin', 'সুপার অ্যাডমিন')),
    actions(reload, signOut),
    card(election.title || t('Election setup', 'ভোটের সেটআপ'), electionFacts(t, tools, election)),
    home ? card(t('Election settings', 'নির্বাচনের সেটিংস'), setupForm(t, election, locked, saved)) : null,
    election.status === 'draft' ? node('div', { class: 'official-grid' },
      rosterSection(t, tools, 'voters', data.voters, locked, saved),
      rosterSection(t, tools, 'candidates', data.candidates, locked, saved),
      observerSetup(t, data.observers, locked, saved), invitationSetup(t, tools, data, saved)) : null,
    launchSection(t, data, saved),
    election.status === 'open' && data.voters.length ? attendance(t, tools, data, saved,
      controls.canReissue && Date.now() < election.invitationClosesAt) : null,
    publishedSection(t, tools, data, results, saved), auditLog(t, tools, data.audit),
    election.status === 'certified' && data.reportsPending === 0
      ? card(t('Next election', 'পরের নির্বাচন'),
        node('details', {}, node('summary', {}, t('Set up next election', 'পরের নির্বাচন সেটআপ করুন')),
          setupForm(t, {}, false, saved, true))) : null,
  ];
}

export function observerView(t, tools, data, results, { refresh, signOut }) {
  const reload = button(t('Refresh status', 'ভোটের খবর আবার দেখুন'), { secondary: true });
  reload.addEventListener('click', refresh);
  return [
    heading(t('Observer view', 'পর্যবেক্ষকের পাতা')),
    actions(reload, signOut),
    card(data.election.title || t('Election overview', 'ভোটের খবর'), electionFacts(t, tools, data.election)),
    results ? card(t('Review results', 'ফল মিলিয়ে দেখুন'), resultsView(t, tools, results)) : null,
    link(t('Public results page', 'সবার জন্য ফলের পাতা'), '#results', true),
    auditLog(t, tools, data.audit),
  ];
}
