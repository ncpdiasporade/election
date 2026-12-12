import { renderHub } from './hub.mjs';
import { officialElection } from './official-election.mjs';

const practice = new URL('./practice/', import.meta.url);
const official = new URL('./official/', import.meta.url);
const main = document.querySelector('#content');
const buttons = document.querySelectorAll('#language-controls button');
let language = 'bn';
try {
  const preferred = sessionStorage.getItem('ncpda-election-language') ?? localStorage.getItem('ncpda-language');
  if (preferred === 'en' || preferred === 'de') language = 'en';
} catch {
  // The portal also works when browser storage is disabled.
}

function t(en, bn) {
  return language === 'en' ? en : bn;
}

function render() {
  const chapter = t('NCP Diaspora Alliance Germany', 'এনসিপি ডায়াসপোরা অ্যালায়েন্স জার্মানি');
  document.documentElement.lang = language;
  document.title = t('Election Portal', 'নির্বাচন পোর্টাল') + ' | ' + chapter;
  document.querySelector('#chapter-label').textContent = chapter;
  document.querySelector('#footer-chapter').textContent = chapter;
  document.querySelector('#language-controls').setAttribute('aria-label', t('Language', 'ভাষা'));
  document.querySelector('#skip-link').textContent = t('Skip to content', 'মূল পাতায় যান');
  document.querySelector('#website-link').firstChild.textContent = t('Main website ', 'মূল ওয়েবসাইট ');
  document.querySelector('#illustration-credit').textContent = t('Illustration credit', 'ইলাস্ট্রেশনের ক্রেডিট');
  document.querySelector('#illustration-attribution').textContent = t('AI-assisted illustration based on a photo by ', 'এআই দিয়ে আঁকা। মূল ছবি তুলেছেন ');
  buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.language === language)));
  renderHub(main, { t, practiceHref: practice.pathname, officialHref: official.pathname, officialElection });
  const illustration = document.createElement('img');
  const asset = new URL('assets/july-hero-illustration-', practice);
  illustration.className = 'portal-backdrop';
  illustration.alt = '';
  illustration.src = asset.href + '720.webp';
  illustration.srcset = asset.href + '720.webp 720w, ' + asset.href + '1440.webp 1440w';
  illustration.sizes = '(max-width: 760px) calc(100vw - 36px), 1120px';
  main.querySelector('.hub-intro').prepend(illustration);
}

buttons.forEach(button => {
  button.addEventListener('click', () => {
    language = button.dataset.language;
    try {
      sessionStorage.setItem('ncpda-election-language', language);
    } catch {
      // Language still changes for this page.
    }
    render();
  });
});

render();

// Keep earlier practice deep links recognizable without sending them to official voting.
function followFormerPracticeLink() {
  const formerStep = window.location.hash;
  if (/^#(home|candidates|rules|help|vote|results|live|committee)$/.test(formerStep)) {
    window.location.replace(practice.href + formerStep);
  }
}
window.addEventListener('hashchange', followFormerPracticeLink);
followFormerPracticeLink();
