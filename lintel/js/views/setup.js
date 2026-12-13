// Connect a Supabase project (this browser only), and see what still stands between the app and launch.
import { h, icon, field, toast } from '../ui.js';
import { readConfig, validateConfig, saveConfig, clearConfig } from '../config.js';

const STEPS = [
  ['Create a Supabase project', 'Free tier is fine to start. Choose a US West region.'],
  ['Run the database files', 'In the SQL editor, run supabase/generated/fair_housing_rules.sql, then supabase/schema.sql.'],
  ['Allow sign-in links back to this site', 'Under Authentication → URL configuration, add this page’s address as a redirect URL.'],
  ['Connect this site', 'Paste the project URL and publishable key below, or put them in js/config.js to connect everyone.'],
  ['Deploy the server functions', 'See the README for the commands and the secrets each function needs. Secrets stay in Supabase, never in this folder.'],
];
const BLOCKERS = [
  ['A California broker license, or a broker of record', 'Needed before charging a commission on leases.'],
  ['A contract with a screening company', 'Credit and background checks stay simulated until one is connected.'],
  ['A lawyer’s review of the rules and the notices', 'Fair housing, fair chance and adverse action wording.'],
  ['Check your employment agreement', 'Make sure your employer has no claim to a side project you build on your own time and equipment.'],
];

export function render(root, ctx) {
  const cfg = readConfig();
  const page = h('div', { class: 'page narrow' });
  root.append(page);
  const list = (rows, numbered) => h('div', { class: 'group' }, ...rows.map(([t, s], i) => h('div', { class: 'item' },
    numbered ? h('span', { class: 'stepnum' }, String(i + 1)) : icon('alert'),
    h('div', { class: 'grow' }, h('div', {}, t), h('div', { class: 'muted' }, s)))));

  page.append(h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Set up Lintel'),
    h('p', { class: 'muted' }, cfg.live
      ? `Connected to ${new URL(cfg.url).host}${cfg.fromBrowser ? ' in this browser only' : ''}.`
      : 'You’re in demo mode. Everything is stored in this browser and checks are simulated.'))));

  page.append(h('div', { class: 'group-title' }, h('h2', {}, 'Go live')), list(STEPS, true));

  const f = { url: cfg.fromBrowser ? cfg.url : '', key: '' };
  const err = h('div', { role: 'alert' });
  page.append(h('div', { class: 'group-title' }, h('h2', {}, 'Connect this browser')),
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      const errors = validateConfig(f.url.trim(), f.key.trim());
      err.replaceChildren(...errors.map((m) => h('p', { class: 'err' }, m)));
      if (errors.length) return;
      saveConfig(f.url, f.key);
      toast('Connected. Reloading…');
      setTimeout(() => location.reload(), 400);
    } },
    field('Project URL', h('input', { type: 'url', value: f.url, placeholder: 'https://your-project.supabase.co', oninput: (e) => { f.url = e.target.value; } })),
    field('Publishable key', h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'anon or sb_publishable_ key', oninput: (e) => { f.key = e.target.value; } }),
      'This key is meant to be public. Never paste the secret service_role key here.'),
    err,
    h('div', { class: 'row', style: 'margin-top:24px;gap:12px' },
      h('button', { class: 'btn' }, 'Connect'),
      cfg.fromBrowser ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { clearConfig(); toast('Back to demo mode'); setTimeout(() => location.reload(), 400); } }, 'Disconnect') : null)));

  page.append(h('div', { class: 'group-title' }, h('h2', {}, 'Before launch')),
    h('p', { class: 'muted', style: 'margin-bottom:12px' }, 'The app can run without these, but real renters and landlords shouldn’t use it until they’re done.'),
    list(BLOCKERS, false),
    h('p', { style: 'margin-top:16px' }, h('a', { href: '#/legal' }, 'Read the fair housing rules the app enforces')));
  if (ctx.api.mode === 'demo') page.append(h('p', { class: 'muted', style: 'margin-top:8px' }, 'Demo data resets when you log out.'));
}
