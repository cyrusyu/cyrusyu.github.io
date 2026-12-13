// Progress through an application, as a row of segments with labels at both ends.
import { h } from '../ui.js';
import { STEPS, stepIndex } from '../applicationFlow.js';

export function timeline(app) {
  const at = stepIndex(app);
  const stopped = app.status === 'denied' || app.status === 'withdrawn';
  const label = stopped ? (app.status === 'denied' ? 'Not approved' : 'Withdrawn') : STEPS[Math.max(0, at - 1)];
  return h('div', { style: 'margin-top:16px' },
    h('div', { class: 'steps', role: 'img', 'aria-label': `Step ${at} of ${STEPS.length}: ${label}` },
      ...STEPS.map((_, i) => h('i', { class: i < at ? (stopped && i === at - 1 ? 'stop' : 'done') : '' }))),
    h('div', { class: 'steps-label' }, h('span', {}, label), h('span', {}, `${Math.min(at, STEPS.length)} of ${STEPS.length}`)));
}
