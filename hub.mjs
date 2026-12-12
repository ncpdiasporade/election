function officialProviderUrl(value) {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return null;

  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function renderHub(container, { t, practiceHref = '/practice/', officialElection = {} }) {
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
  const { status: configuredStatus, providerUrl } = officialElection ?? {};
  const providerHref = configuredStatus === 'open' ? officialProviderUrl(providerUrl) : null;
  let status = configuredStatus;
  if (!statuses.has(status) || (status === 'open' && !providerHref)) status = 'unconfigured';

  const hub = element('div', 'shell election-hub');
  const intro = element('div', 'page-intro hub-intro');
  intro.append(
    element('h1', '', t('Election Portal', 'নির্বাচন পোর্টাল')),
    element('p', '', t('Access the official election or try the process in practice mode.', 'আনুষ্ঠানিক নির্বাচনে অংশ নিন বা আগে অনুশীলন করে দেখুন।')),
  );

  const choices = element('div', 'hub-options');
  const official = element('article', 'hub-card hub-official');
  const officialStatus = element('p', 'hub-status', statuses.get(status));
  officialStatus.dataset.status = status;
  official.append(
    officialStatus,
    element('h2', '', t('Official Election', 'আসল নির্বাচন')),
    element('p', '', t('Eligible members cast their official ballot through the election committee’s voting service.', 'যাঁদের ভোট দেওয়ার অধিকার আছে, তাঁরা নির্বাচন কমিটির নির্ধারিত সেবায় ভোট দেবেন।')),
  );

  if (providerHref) {
    const link = element('a', 'button button-primary hub-action', t('Open official ballot', 'আনুষ্ঠানিক ব্যালট খুলুন'));
    link.href = providerHref;
    link.rel = 'noopener noreferrer';
    official.append(link);
  } else {
    official.append(element('p', 'hub-note', t('Follow the election committee’s official notices for updates.', 'সর্বশেষ খবরের জন্য নির্বাচন কমিটির আনুষ্ঠানিক নোটিশ দেখুন।')));
  }

  const practice = element('article', 'hub-card hub-practice');
  const practiceStatus = element('p', 'hub-status', t('Practice only', 'শুধু অনুশীলন'));
  practiceStatus.dataset.status = 'practice';
  const practiceLink = element('a', 'button button-secondary hub-action', t('Start practice', 'অনুশীলন শুরু করুন'));
  practiceLink.href = practiceHref;
  practice.append(
    practiceStatus,
    element('h2', '', t('Practice Election', 'অনুশীলন নির্বাচন')),
    element('p', '', t('Use sample data to try voting and explore the committee tools.', 'নমুনা তথ্য দিয়ে ভোট দিয়ে দেখুন ও কমিটির কাজের ধাপগুলো ঘুরে দেখুন।')),
    practiceLink,
  );

  choices.append(official, practice);
  hub.append(intro, choices);
  container.replaceChildren(hub);
}
