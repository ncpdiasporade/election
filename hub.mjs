export function renderHub(container, { t, practiceHref = '/practice/', officialHref = '/official/', officialElection = {} }) {
  const document = container.ownerDocument;

  function element(tagName, className, label) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (label) node.textContent = label;
    return node;
  }

  const statuses = new Map([
    ['unconfigured', t('No official election open', 'আসল ভোট এখনো খোলা হয়নি')],
    ['upcoming', t('Voting has yet to open', 'ভোট এখনো শুরু হয়নি')],
    ['open', t('Voting open', 'ভোট চলছে')],
    ['closed', t('Voting closed', 'ভোটগ্রহণ শেষ')],
    ['certified', t('Results certified', 'ফলাফল অনুমোদিত হয়েছে')],
  ]);
  const { status: configuredStatus, native } = officialElection ?? {};
  const status = native && statuses.has(configuredStatus) ? configuredStatus : 'unconfigured';

  const hub = element('div', 'shell election-hub');
  const intro = element('div', 'page-intro hub-intro');
  intro.append(
    element('h1', '', t('Election Portal', 'নির্বাচন পোর্টাল')),
    element('p', '', t('Access the official election or try the process in practice mode.', 'আসল নির্বাচনে ভোট দিন, অথবা আগে অনুশীলন করে দেখুন।')),
  );

  const choices = element('div', 'hub-options');
  const official = element('article', 'hub-card hub-official');
  const officialStatus = element('p', 'hub-status', statuses.get(status));
  officialStatus.dataset.status = status;
  official.append(
    officialStatus,
    element('h2', '', t('Official Election', 'আসল নির্বাচন')),
    element('p', '', t('Eligible members sign in here to cast their official ballot.', 'যাঁদের ভোট দেওয়ার অধিকার আছে, তাঁরা এখানেই লগইন করে ভোট দিতে পারবেন।')),
  );

  if (native) {
    const link = element('a', 'button button-primary hub-action', t('Open official election', 'আসল নির্বাচনে যান'));
    link.href = officialHref;
    official.append(link);
  } else {
    official.append(element('p', 'hub-note', t('Follow the election committee’s official notices for updates.', 'সর্বশেষ খবরের জন্য নির্বাচন কমিটির নোটিশ দেখুন।')));
  }

  const practice = element('article', 'hub-card hub-practice');
  const practiceStatus = element('p', 'hub-status', t('Practice only', 'শুধু অনুশীলন'));
  practiceStatus.dataset.status = 'practice';
  const practiceLink = element('a', 'button button-secondary hub-action', t('Start practice', 'অনুশীলন শুরু করুন'));
  practiceLink.href = practiceHref;
  practice.append(
    practiceStatus,
    element('h2', '', t('Practice Election', 'অনুশীলন নির্বাচন')),
    element('p', '', t('Use sample data to try voting and explore the committee tools.', 'নমুনা তথ্য দিয়ে ভোট দিয়ে দেখুন। কমিটি কীভাবে ভোট চালায়, সেটাও দেখতে পারবেন।')),
    practiceLink,
  );

  choices.append(official, practice);
  hub.append(intro, choices);
  container.replaceChildren(hub);
}
