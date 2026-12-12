import { election } from './data.mjs';
import { animateVoterStep } from './motion.mjs';
import { INVITATION_MINUTES } from './timing.mjs';

function node(tag, className = '', text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function action(label, className, handler) {
  const button = node('button', className, label);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

export function createVoterFlow({
  show, t, getStatus, getInvitation, redeemInvitation, getContests, onAccepted, hasNextInvitation,
}) {
  const steps = ['invitation', 'ballot', 'review', 'accepted'];
  let step = 'invitation';
  const selections = new Map();
  let acknowledged = false;
  let submissionUnavailable = false;

  function progress() {
    const labels = [
      t('Invitation', 'আমন্ত্রণ'),
      t('Ballot', 'ব্যালট'),
      t('Review', 'মিলিয়ে দেখুন'),
      t('Confirmation', 'রসিদ'),
    ];
    const currentIndex = steps.indexOf(step);
    const list = node('ol', 'voter-progress');
    list.setAttribute('aria-label', t('Voting steps', 'ভোট দেওয়ার ধাপ'));
    labels.forEach((label, index) => {
      const item = node('li');
      item.dataset.state = index === currentIndex ? 'current' : index < currentIndex ? 'complete' : 'pending';
      if (index === currentIndex) item.setAttribute('aria-current', 'step');
      const number = node('span', 'voter-step-number', t(String(index + 1), '১২৩৪'[index]));
      number.setAttribute('aria-hidden', 'true');
      item.append(number, node('span', 'voter-step-label', label));
      list.append(item);
    });
    return list;
  }

  function heading(card, title, copy) {
    const titleElement = node('h1', 'voter-heading', title);
    titleElement.tabIndex = -1;
    card.append(
      node('p', 'voter-kicker', t('Election test', 'পরীক্ষামূলক নির্বাচন')),
      titleElement,
    );
    if (copy) card.append(node('p', 'voter-copy', copy));
    return titleElement;
  }

  function backToHome() {
    return action(t('Election home', 'শুরুর পাতা'), 'button button-secondary', () => show('home'));
  }

  function openHelp() {
    return action(t('Get help', 'সাহায্য নিন'), 'text-link', () => show('help'));
  }

  function focusStep(container) {
    container.querySelector('.voter-heading')?.focus({ preventScroll: true });
    container.querySelector('.voter-flow')?.scrollIntoView?.({ block: 'start' });
  }

  function changeStep(nextStep, container) {
    step = nextStep;
    render(container);
    animateVoterStep(container);
    focusStep(container);
  }

  function invitationField(name, type, label) {
    const field = node('label', 'voter-field');
    const input = node('input');
    input.name = name;
    input.type = type;
    input.required = true;
    input.autocomplete = 'off';
    input.spellcheck = false;
    field.append(node('span', '', label), input);
    return { field, input };
  }

  function renderInvitation(card, container) {
    const invitation = getInvitation();
    const minutes = new Intl.NumberFormat(t('en-GB', 'bn-BD')).format(INVITATION_MINUTES);
    if (!invitation || Date.now() >= invitation.expiresAt) {
      heading(card,
        invitation
          ? t('Invitation expired', 'আমন্ত্রণের মেয়াদ শেষ')
          : t('Invitation pending', 'আমন্ত্রণ এখনো দেওয়া হয়নি'),
        invitation
          ? t(`Sign-in details are valid for ${minutes} minutes after the invitation is issued.`,
            `আমন্ত্রণ দেওয়ার পর ${minutes} মিনিটের মধ্যে সাইন ইন করতে হবে।`)
          : t('Open the admin page to issue a test invitation.',
            'পরীক্ষার আমন্ত্রণ দিতে অ্যাডমিন পাতা খুলুন।'));
      const actions = node('div', 'voter-actions');
      actions.append(backToHome(), openHelp());
      card.append(actions);
      return;
    }

    heading(card, t('Sign in with your test invitation', 'পরীক্ষার আমন্ত্রণ দিয়ে সাইন ইন করুন'),
      t(`Enter the username and password from your test invitation. You can use them once, within ${minutes} minutes.`,
        `পরীক্ষার আমন্ত্রণে দেওয়া ব্যবহারকারীর নাম ও পাসওয়ার্ড লিখুন। ${minutes} মিনিটের মধ্যে এগুলো একবার ব্যবহার করতে পারবেন।`));

    const expiresAt = new Date(invitation.expiresAt);
    const deadline = node('p', 'voter-invitation-meta');
    const time = node('time', '', new Intl.DateTimeFormat(t('en-GB', 'bn-BD'), {
      dateStyle: 'medium', timeStyle: 'medium', hourCycle: 'h23', timeZone: election.timeZone,
    }).format(expiresAt));
    time.dateTime = expiresAt.toISOString();
    deadline.append(t('Invitation expires ', 'এই আমন্ত্রণ দিয়ে সাইন ইন করা যাবে '), time,
      t(' (Berlin time).', ' পর্যন্ত (বার্লিন সময়)।'));

    const form = node('form', 'voter-form');
    form.autocomplete = 'off';
    const username = invitationField('username', 'text', t('Username', 'ব্যবহারকারীর নাম'));
    const password = invitationField('password', 'password', t('Password', 'পাসওয়ার্ড'));
    const credentials = node('div', 'voter-credentials');
    credentials.append(username.field, password.field);
    const error = node('p', 'voter-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;

    const signIn = node('button', 'button button-primary', t('Sign in', 'সাইন ইন করুন'));
    signIn.type = 'submit';
    const fill = action(t('Use test invitation', 'পরীক্ষার আমন্ত্রণ ব্যবহার করুন'), 'button button-secondary', () => {
      if (Date.now() >= invitation.expiresAt || getStatus() !== 'open') {
        render(container);
        focusStep(container);
        return;
      }
      username.input.value = invitation.username;
      password.input.value = invitation.password;
      error.hidden = true;
      signIn.focus();
    });

    form.addEventListener('submit', event => {
      event.preventDefault();
      if (step !== 'invitation' || !form.isConnected) return;
      const result = redeemInvitation(username.input.value.trim(), password.input.value);
      if (result === 'accepted') {
        username.input.value = '';
        password.input.value = '';
        changeStep('ballot', container);
        return;
      }
      if (result === 'closed') {
        render(container);
        focusStep(container);
        return;
      }

      password.input.value = '';
      error.textContent = {
        invalid: t('The username or password is incorrect.', 'ব্যবহারকারীর নাম অথবা পাসওয়ার্ড সঠিক নয়।'),
        expired: t('This invitation has expired.', 'এই আমন্ত্রণের মেয়াদ শেষ হয়েছে।'),
        used: t('This invitation has already been used.', 'এই আমন্ত্রণ ইতিমধ্যে ব্যবহার করা হয়েছে।'),
      }[result];
      error.hidden = false;
      if (result === 'invalid') password.input.focus();
      else {
        signIn.disabled = true;
        fill.disabled = true;
      }
    });

    const actions = node('div', 'voter-actions');
    actions.append(signIn, fill, openHelp());
    form.append(credentials, error, actions);
    card.append(deadline, form);
  }

  function chosenCandidates(contests) {
    if (!acknowledged || contests.length === 0) return null;
    const choices = contests.map(contest =>
      contest.candidates.find(candidate => candidate.id === selections.get(contest.id)));
    return choices.every(Boolean) ? choices : null;
  }

  function disclosure() {
    const note = node('p', 'voter-privacy-note',
      t('In the proposed live election, only the super admin would receive your name and voting choices by email. This test sends no email.',
        'আসল নির্বাচনে আপনি কাকে ভোট দেন, তা আপনার নামসহ শুধু সুপার অ্যাডমিনের ইমেইলে যাবে। এই পরীক্ষায় কোনো ইমেইল পাঠানো হয় না।'));
    note.id = 'voter-disclosure';
    return note;
  }

  function renderBallot(card, container, contests) {
    heading(card, t('Mark your ballot', 'কাকে ভোট দেবেন বেছে নিন'),
      t('Choose one candidate for each position. You can review all of your choices before submitting.',
        'প্রতি পদে একজনকে বেছে নিন। ভোট দেওয়ার আগে সব পছন্দ মিলিয়ে নিতে পারবেন।'));

    const form = node('form', 'voter-form');
    const groups = node('div', 'voter-contests');
    const review = node('button', 'button button-primary', t('Review ballot', 'পছন্দ মিলিয়ে নিন'));
    review.type = 'submit';
    const updateReview = () => { review.disabled = chosenCandidates(contests) === null; };

    contests.forEach((contest, index) => {
      const options = node('fieldset', 'voter-options');
      options.append(node('legend', '', t(contest.label.en, contest.label.bn)));
      for (const candidate of contest.candidates) {
        const option = node('label', 'voter-option voter-option-rectangle');
        const radio = node('input');
        radio.type = 'radio';
        radio.name = `contest-${index}`;
        radio.value = candidate.id;
        radio.required = true;
        radio.checked = selections.get(contest.id) === candidate.id;
        radio.addEventListener('change', () => {
          selections.set(contest.id, candidate.id);
          updateReview();
        });
        option.append(radio, node('span', 'voter-option-name', t(candidate.name.en, candidate.name.bn)));
        options.append(option);
      }
      groups.append(options);
    });

    const acknowledgement = node('label', 'voter-acknowledgement');
    const checkbox = node('input', 'voter-acknowledge');
    checkbox.type = 'checkbox';
    checkbox.name = 'acknowledge-identified-ballot';
    checkbox.required = true;
    checkbox.checked = acknowledged;
    checkbox.setAttribute('aria-describedby', 'voter-disclosure');
    checkbox.addEventListener('change', () => {
      acknowledged = checkbox.checked;
      updateReview();
    });
    acknowledgement.append(checkbox, node('span', '',
      t('I agree that only the super admin would receive my name and voting choices by email in a live election.',
        'আমি রাজি। আসল নির্বাচনে আমার নাম আর আমি কাকে ভোট দিই, তা ইমেইলে শুধু সুপার অ্যাডমিন পাবেন।')));
    updateReview();

    form.addEventListener('submit', event => {
      event.preventDefault();
      if (step === 'ballot' && form.isConnected && chosenCandidates(contests)) changeStep('review', container);
    });

    const actions = node('div', 'voter-actions');
    actions.append(review, openHelp());
    form.append(disclosure(), groups, acknowledgement, actions);
    card.append(form);
  }

  function renderReview(card, container, contests) {
    heading(card, t('Review your choices', 'পছন্দ মিলিয়ে নিন'),
      t('Check your choice for each position before submitting your test vote.',
        'পরীক্ষার ভোট জমা দেওয়ার আগে প্রতি পদে কাকে বেছে নিয়েছেন, দেখে নিন।'));
    const selected = chosenCandidates(contests);
    const summary = node('dl', 'voter-review');
    contests.forEach((contest, index) => {
      const row = node('div', 'voter-review-row');
      const candidate = selected[index];
      row.append(
        node('dt', '', t(contest.label.en, contest.label.bn)),
        node('dd', '', t(candidate.name.en, candidate.name.bn)),
      );
      summary.append(row);
    });
    const actions = node('div', 'voter-actions');
    const cast = action(t('Submit test vote', 'পরীক্ষার ভোট জমা দিন'), 'button button-primary', () => {
      if (step !== 'review' || !cast.isConnected) return;
      const currentStatus = getStatus();
      const currentSelection = currentStatus === 'open' ? chosenCandidates(getContests()) : null;
      if (currentStatus === 'open' && !currentSelection) {
        changeStep('ballot', container);
        return;
      }
      if (currentStatus !== 'open' || !onAccepted(currentSelection.map(candidate => candidate.id))) {
        submissionUnavailable = true;
        render(container);
        focusStep(container);
        return;
      }

      selections.clear();
      acknowledged = false;
      changeStep('accepted', container);
    });
    actions.append(
      cast,
      action(t('Edit choices', 'পছন্দ বদলান'), 'button button-secondary',
        () => changeStep('ballot', container)),
    );
    card.append(summary, disclosure(), actions);
  }

  function renderReceipt(card, container, status) {
    card.classList.add('voter-receipt');
    heading(card, t('Your vote was recorded in this test', 'এই পরীক্ষায় আপনার ভোট জমা হয়েছে'));
    const actions = node('div', 'voter-actions');
    if (status === 'open' && hasNextInvitation?.()) {
      actions.append(action(t('Vote with next test invitation', 'পরের পরীক্ষার আমন্ত্রণে ভোট দিন'),
        'button button-primary', () => changeStep('invitation', container)));
    }
    actions.append(backToHome(), openHelp());
    card.append(actions);
  }

  function renderUnavailable(card, status) {
    const messages = {
      upcoming: [
        t('Voting has not opened', 'ভোট এখনো শুরু হয়নি'),
        t('Check the election schedule for the voting window.', 'ভোটের সময় জানতে ভোটের সময় দেখুন।'),
      ],
      closed: [
        t('Voting has closed', 'ভোট শেষ হয়েছে'),
        t('Return to the election home for the latest announcement.', 'সর্বশেষ খবর দেখতে শুরুর পাতায় ফিরুন।'),
      ],
      unavailable: [
        t('Ballot unavailable', 'এখন ভোট দেওয়া যাচ্ছে না'),
        t('Your test vote could not be recorded. Check the election status or get help.',
          'পরীক্ষার ভোটটি জমা হয়নি। ভোট চলছে কি না দেখুন বা সাহায্য নিন।'),
      ],
      empty: [
        t('Ballot unavailable', 'এখন ভোট দেওয়া যাচ্ছে না'),
        t('Election positions and candidates are still being prepared.',
          'পদ আর প্রার্থীর তালিকা এখনো তৈরি হয়নি।'),
      ],
    };
    heading(card, ...(messages[status] ?? messages.closed));
    const actions = node('div', 'voter-actions');
    actions.append(backToHome(), openHelp());
    card.append(actions);
  }

  function render(container) {
    const status = getStatus();
    const contests = status === 'open' && (step === 'ballot' || step === 'review') ? getContests() : [];
    if (step === 'review' && status === 'open' && !chosenCandidates(contests)) step = 'ballot';
    const flow = node('section', 'voter-flow');
    flow.dataset.voterStage = step;
    const card = node('section', 'voter-card');

    if (step === 'accepted' || status === 'open') flow.append(progress());
    if (step === 'accepted') renderReceipt(card, container, status);
    else if (status !== 'open') renderUnavailable(card, status);
    else if (submissionUnavailable) renderUnavailable(card, 'unavailable');
    else if (step === 'review') renderReview(card, container, contests);
    else if (step === 'ballot') {
      if (contests.length && contests.every(contest => contest.candidates.length)) renderBallot(card, container, contests);
      else renderUnavailable(card, 'empty');
    } else renderInvitation(card, container);

    flow.append(card);
    container.replaceChildren(flow);
  }

  return {
    render,
    open: () => show('vote'),
    isAccepted: () => step === 'accepted',
  };
}
