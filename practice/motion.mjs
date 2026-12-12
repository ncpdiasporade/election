const routeMotion = {
  home: [
    ['.hero-copy', 'enter'],
    ['.calendar-panel', 'detail'],
    ['.resource', 'card'],
  ],
  candidates: [
    ['.page-intro', 'enter'],
    ['.live-candidate, .candidate-card', 'card'],
  ],
  live: [
    ['.page-intro', 'enter'],
    ['.live-summary', 'detail'],
    ['.live-candidate', 'card'],
  ],
  results: [
    ['.page-intro', 'enter'],
    ['.live-summary', 'detail'],
    ['.live-candidate', 'card'],
  ],
  committee: [
    ['.committee-intro', 'enter'],
    ['.committee-setup-intro, .committee-metrics', 'detail'],
    ['.committee-card', 'card'],
  ],
  rules: [['.page-intro', 'enter'], ['.reading-list', 'detail']],
  help: [['.page-intro', 'enter'], ['.faq-list', 'detail']],
};

const previousRoutes = new WeakMap();

function allowsMotion() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function markGroup(container, selector, motion) {
  container.querySelectorAll(selector).forEach((element, index) => {
    element.dataset.electionMotion = motion;
    element.dataset.electionMotionOrder = String(Math.min(index, 3));
  });
}

function observeStory(container) {
  const story = container.querySelector('[data-motion-story]');
  if (!story) return null;
  if (!('IntersectionObserver' in window)) {
    story.dataset.electionMotion = 'story';
    return null;
  }

  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    if (allowsMotion()) story.dataset.electionMotion = 'story';
    observer.disconnect();
  }, { threshold: 0.18 });
  observer.observe(story);
  return observer;
}

export function animateVoterStep(container) {
  if (!allowsMotion()) return;
  markGroup(container, '.voter-card:not(.voter-receipt)', 'step');
  markGroup(container, '.voter-receipt', 'receipt');
  markGroup(container, '.voter-progress [aria-current="step"] .voter-step-number', 'step-marker');
}

export function animateRoute(container, route, phase) {
  const previous = previousRoutes.get(container);
  previous?.observer?.disconnect();

  const changesWithPhase = route === 'committee' || route === 'live' || route === 'results';
  const key = changesWithPhase ? `${route}:${phase}` : route;
  const current = { key, observer: null };
  previousRoutes.set(container, current);
  if (previous?.key === key || !allowsMotion()) return;

  if (route === 'vote') {
    animateVoterStep(container);
    return;
  }

  for (const [selector, motion] of routeMotion[route] ?? []) {
    markGroup(container, selector, motion);
  }
  if (route === 'home') current.observer = observeStory(container);
}
