import { h } from '../ui.js';
import { STEPS, stepIndex } from '../applicationFlow.js';

export function timeline(app) {
  const at = stepIndex(app);
  const stopped = app.status === 'denied' || app.status === 'withdrawn';
  return h('ol', { class: 'timeline', 'aria-label': 'Application progress' }, ...STEPS.map((s, i) => {
    let cls = i < at ? 'done' : i === at ? (stopped ? 'stop' : 'now') : '';
    if (app.status === 'leased') cls = 'done';
    const label = stopped && i === at ? (app.status === 'denied' ? 'Not approved' : 'Withdrawn') : s;
    return h('li', { class: cls, 'aria-current': cls === 'now' ? 'step' : null }, label);
  }));
}
