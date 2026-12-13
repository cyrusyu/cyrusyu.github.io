import { h, field, check, toast, money } from '../ui.js';
import { PROTECTED_TRAITS } from '../rules/fairHousing.js';
import { freshState } from '../store.js';
import { SCREENING_BUREAU } from '../applicationFlow.js';

const ALWAYS = () => h('span', { class: 'vis always' }, 'Shared when you apply');
const PRIVATE = () => h('span', { class: 'vis private' }, 'Only you');

export function render(root, ctx) {
  const p = ctx.state.passport;
  const meter = h('div');
  const done = () => [p.name.trim(), p.identity.status === 'verified', p.credit.status === 'verified', p.income.status === 'verified', p.moveIn, Number(p.occupants) >= 1].filter(Boolean).length;
  const paintMeter = () => {
    const n = done(), total = 6;
    meter.replaceChildren(h('div', { class: 'meter', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': n, 'aria-label': 'Profile complete' }, h('i', { style: `width:${(n / total) * 100}%` })),
      h('p', { class: 'hint' }, n === total ? 'Your profile is ready. Apply to any verified listing with one tap.' : `${n} of ${total} done. Needed before you apply: your name, ID, credit, income, move-in date and household size.`));
  };
  const commit = () => { ctx.save(); paintMeter(); };
  const bind = (obj, key, attrs = {}) => ({ value: obj[key], ...attrs, oninput: (e) => { obj[key] = attrs.type === 'number' ? e.target.value : e.target.value; commit(); } });
  const shareToggle = (key) => check('Share with landlords', { checked: p.share[key], onchange: (e) => { p.share[key] = e.target.checked; commit(); } });

  const verifyBtn = (label, onVerify, verified) => verified
    ? h('span', { class: 'badge ok' }, 'Verified (demo)')
    : h('button', { class: 'btn', type: 'button', onclick: () => { onVerify(); ctx.save(); ctx.rerender(); toast('Verified (demo)'); } }, label);

  const section = (title, visibility, ...body) => h('section', { class: 'panel' }, h('div', { class: 'step-head' }, h('h2', {}, title), visibility), ...body);

  root.append(h('div', { class: 'steps' },
    h('div', {}, h('h1', {}, 'Your renter profile'), h('p', { class: 'muted' }, 'Fill it in once and reuse it for every application. Each part says who can see it.'), meter),

    section('About you', ALWAYS(),
      h('div', { class: 'row' },
        field('Full name', h('input', bind(p, 'name', { autocomplete: 'name' }))),
        field('Email for notices', h('input', bind(p, 'email', { type: 'email', autocomplete: 'email' })), 'Only you. We use it to send you decisions and notices.'))),

    section('Identity', ALWAYS(),
      h('p', {}, 'Confirm you are who you say you are with a photo ID and a selfie. Landlords see only that you’re verified, never your ID or its number.'),
      verifyBtn('Verify my ID (demo)', () => { p.identity = { status: 'verified', at: new Date().toISOString() }; }, p.identity.status === 'verified'),
      h('p', { class: 'hint' }, 'In the real app a licensed identity provider does this check. The prototype asks for no ID.')),

    section('Credit report', ALWAYS(),
      h('p', {}, 'One report you pay for once and reuse for 30 days with every landlord on Lintel. No landlord here charges you a second screening fee. Checking your own report doesn’t lower your score.'),
      p.credit.status === 'verified'
        ? h('p', {}, h('span', { class: 'badge ok' }, 'Verified (demo)'), ` Score ${p.credit.score} from ${p.credit.bureau}. Good until ${new Date(p.credit.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.`)
        : verifyBtn('Get my credit report (demo)', () => {
          const seed = [...(p.name || 'renter')].reduce((a, c) => a + c.charCodeAt(0), 0);
          const now = new Date();
          p.credit = { status: 'verified', score: 660 + (seed % 120), bureau: SCREENING_BUREAU.name, at: now.toISOString(), expiresAt: new Date(now.getTime() + 30 * 864e5).toISOString() };
        }, false),
      h('p', { class: 'hint' }, 'Landlords see your score and the bureau’s name. They never see account details.')),

    section('Income', ALWAYS(),
      h('div', { class: 'row' },
        field('Monthly income before tax', h('input', bind(p.income, 'monthlyIncome', { type: 'number', min: 0, step: 100, inputmode: 'numeric' })), 'Intern stipends and offer letters count.'),
        h('div', {}, field('Job or school', h('input', bind(p.income, 'employer', { placeholder: 'e.g. Engineering intern' }))), shareToggle('employer'))),
      p.income.status === 'verified'
        ? h('span', { class: 'badge ok' }, 'Verified (demo)')
        : h('button', { class: 'btn', type: 'button', onclick: () => {
          if (!(Number(p.income.monthlyIncome) > 0)) { toast('Enter your monthly income first'); return; }
          p.income.status = 'verified'; p.income.at = new Date().toISOString(); ctx.save(); ctx.rerender(); toast('Verified (demo)');
        } }, 'Verify income (demo)'),
      h('div', { class: 'callout', style: 'margin-top:16px' },
        check('I have a housing voucher or other rent subsidy', { checked: p.subsidy, onchange: (e) => { p.subsidy = e.target.checked; commit(); ctx.rerender(); } }),
        p.subsidy ? h('div', { style: 'margin-top:10px' },
          field('Monthly amount the subsidy pays', h('input', bind(p, 'subsidyAmount', { type: 'number', min: 0, step: 50 })), 'Landlords measure your income against only the part of rent you pay.'),
          check('I can show other proof I pay on time (bank statements, rent receipts) instead of a credit score', { checked: p.altProofOfPayment, onchange: (e) => { p.altProofOfPayment = e.target.checked; commit(); } })) : null)),

    section('Household', ALWAYS(),
      h('div', { class: 'row' },
        field('People who will live there, including you', h('input', bind(p, 'occupants', { type: 'number', min: 1, max: 12 })), 'Just the number. We don’t ask who they are.'),
        field('Move-in date', h('input', bind(p, 'moveIn', { type: 'date' }))),
        field('Cats', h('input', { type: 'number', min: 0, max: 5, value: p.pets.cats, oninput: (e) => { p.pets.cats = Number(e.target.value) || 0; commit(); } })),
        field('Dogs', h('input', { type: 'number', min: 0, max: 5, value: p.pets.dogs, oninput: (e) => { p.pets.dogs = Number(e.target.value) || 0; commit(); } }))),
      check('Someone in the household smokes', { checked: p.smoker, onchange: (e) => { p.smoker = e.target.checked; commit(); } }),
      h('p', { class: 'hint' }, 'Assistance animals aren’t pets, so don’t list them here. You can ask any landlord for an accommodation directly.'),
      h('div', { class: 'row', style: 'margin-top:12px' }, h('div', {}, field('Monthly budget', h('input', bind(p, 'budget', { type: 'number', min: 0, step: 100 }))), PRIVATE()))),

    section('Lifestyle', h('span', { class: 'vis' }, 'You choose'),
      h('p', { class: 'muted' }, 'Optional. Turn on only what you want landlords to see. It never affects whether you meet a landlord’s standards.'),
      lifeRow('Daily schedule', sel(p.lifestyle, 'schedule', commit, ['', 'Prefer not to say'], ['Early riser', 'Early riser'], ['Regular hours', 'Regular hours'], ['Night owl', 'Night owl'], ['Shift work', 'Shift work']), shareToggle('schedule')),
      lifeRow('At home I’m', sel(p.lifestyle, 'social', commit, ['', 'Prefer not to say'], ['Quiet', 'Quiet'], ['Social', 'Social'], ['A bit of both', 'A bit of both']), shareToggle('social')),
      lifeRow('Work from home', check('I work from home some days', { checked: p.lifestyle.wfh, onchange: (e) => { p.lifestyle.wfh = e.target.checked; commit(); } }), shareToggle('wfh')),
      lifeRow('Guests', sel(p.lifestyle, 'guests', commit, ['', 'Prefer not to say'], ['Rarely', 'Rarely'], ['Sometimes', 'Sometimes'], ['Often', 'Often']), shareToggle('guests')),
      lifeRow('A note to landlords', h('textarea', { rows: 3, maxlength: 400, placeholder: 'What you’re like as a tenant: tidy, quiet, handy…', value: p.lifestyle.about, oninput: (e) => { p.lifestyle.about = e.target.value; commit(); } }), shareToggle('about')),
      h('p', { class: 'hint' }, 'Keep this about you as a tenant. Leave out religion, family plans, health, background and anything similar; landlords can’t use it.')),

    section('What we never ask, and why', null,
      h('p', {}, 'Fair-housing law forbids choosing tenants by these traits, so Lintel never asks for them and landlords can’t filter by them:'),
      h('ul', { class: 'never' }, ...PROTECTED_TRAITS.map((t) => h('li', {}, t))),
      h('p', { class: 'hint', style: 'margin-top:10px' }, 'If a landlord asks you about any of these, you can report it from your application.')),

    section('Your data', null,
      h('p', {}, 'Everything here is stored only in this browser. You can delete it at any time.'),
      (() => {
        const box = h('div');
        const ask = () => box.replaceChildren(
          h('p', {}, h('strong', {}, 'Delete your profile, applications and listings you added from this browser? This can’t be undone.')),
          h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' },
            h('button', { class: 'btn danger', type: 'button', onclick: () => { Object.assign(ctx.state, freshState()); ctx.save(); ctx.rerender(); toast('Your data was deleted'); } }, 'Yes, delete my data'),
            h('button', { class: 'btn ghost', type: 'button', onclick: idle }, 'Keep my data')));
        const idle = () => box.replaceChildren(h('button', { class: 'btn danger', type: 'button', onclick: ask }, 'Delete my data'));
        idle();
        return box;
      })()),
  ));
  paintMeter();
}

function lifeRow(label, control, toggle) {
  return h('div', { class: 'share-row' }, h('div', { style: 'flex:1' }, h('label', {}, label, control)), toggle);
}
function sel(obj, key, commit, ...pairs) {
  const el = h('select', { onchange: (e) => { obj[key] = e.target.value; commit(); } }, ...pairs.map(([v, t]) => h('option', { value: v }, t)));
  el.value = obj[key];
  return el;
}
