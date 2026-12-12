export const election = {
  chapter: { en: 'NCP Diaspora Alliance Germany', bn: 'এনসিপি ডায়াসপোরা অ্যালায়েন্স জার্মানি' },
  name: { en: 'Germany chapter election', bn: 'জার্মানি চ্যাপ্টারের নির্বাচন' },
  timeZone: 'Europe/Berlin',
};

export const sampleSetup = {
  voters: [
    { firstName: 'Alex', lastName: 'Demo', mobile: '+49000100001', email: 'alex@example.test' },
    { firstName: 'Taylor', lastName: 'Demo', mobile: '+49000100002', email: 'taylor@example.test' },
    { firstName: 'Casey', lastName: 'Demo', mobile: '+49000100003', email: 'casey@example.test' },
  ],
  candidates: [
    { name: 'Sample Candidate A', position: 'Convener', mobile: '+49000100011' },
    { name: 'Sample Candidate B', position: 'Convener', mobile: '+49000100012' },
    { name: 'Sample Candidate C', position: 'Member Secretary', mobile: '+49000100013' },
    { name: 'Sample Candidate D', position: 'Member Secretary', mobile: '+49000100014' },
  ],
  observers: ['observer1@example.test', 'observer2@example.test', 'observer3@example.test'],
};

const sampleNames = new Map([
  ['Sample Candidate A', 'নমুনা প্রার্থী ক'],
  ['Sample Candidate B', 'নমুনা প্রার্থী খ'],
  ['Sample Candidate C', 'নমুনা প্রার্থী গ'],
  ['Sample Candidate D', 'নমুনা প্রার্থী ঘ'],
]);

const translatedPositions = new Map([
  ['convener', 'আহ্বায়ক'],
  ['member secretary', 'সদস্যসচিব'],
]);

export function ballotFromRows(rows, translate = true) {
  const contests = new Map();
  rows.forEach(({ name, position }, index) => {
    const positionKey = position.toLowerCase();
    let contest = contests.get(positionKey);
    if (!contest) {
      contest = {
        id: `contest-${contests.size + 1}`,
        label: { en: position, bn: translate ? translatedPositions.get(positionKey) ?? position : position },
        candidates: [],
      };
      contests.set(positionKey, contest);
    }
    contest.candidates.push({
      id: `candidate-${index + 1}`,
      name: { en: name, bn: translate ? sampleNames.get(name) ?? name : name },
    });
  });
  return [...contests.values()];
}
