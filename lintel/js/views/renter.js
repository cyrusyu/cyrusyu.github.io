// Renter profile: built once, reused for every application. Each row says who sees it.
import { h, icon, field, toggle, stepper, toast, errorText, dateText, money } from '../ui.js';

const VIS = {
  shared: ['shared', 'Landlords see this'],
  choose: ['', 'You choose'],
  private: ['', 'Only you'],
};
const vis = (k) => h('span', { class: `vis ${VIS[k][0]}` }, VIS[k][1]);

export async function render(root, ctx) {
  const [p, verif] = await Promise.all([ctx.api.renterProfile(), ctx.api.verifications()]);
  const page = h('div', { class: 'page narrow' });
  root.append(page);
  const dirty = { on: false };
  const saveBar = h('button', { class: 'btn', type: 'submit', form: 'rp' }, 'Save changes');

  const set = (k, v) => { p[k] = v; dirty.on = true; };
  const input = (k, attrs = {}) => h('input', { value: p[k] ?? '', oninput: (e) => set(k, attrs.type === 'number' ? e.target.value : e.target.value), ...attrs });
  const lifestyle = (k, attrs = {}) => h('input', { value: p.lifestyle[k] ?? '', maxlength: 400, oninput: (e) => { p.lifestyle[k] = e.target.value; dirty.on = true; }, ...attrs });
  const share = (k) => toggle({ checked: p.share[k], 'aria-label': `Share ${k} with landlords`, onchange: (e) => { p.share[k] = e.target.checked; dirty.on = true; } });

  // ---- checks
  const checkRow = (kind, title, what, action) => {
    const v = verif[kind];
    const done = v?.status === 'verified';
    const pending = v?.status === 'pending';
    let detail = what;
    if (done && kind === 'credit') detail = `Score ${v.detail.score} from ${v.detail.bureau}. Good until ${dateText(v.expiresAt, { month: 'short', day: 'numeric' })}.`;
    if (done && kind === 'income') detail = `${money(v.detail.monthlyIncome)} a month, verified.`;
    if (done && kind === 'identity') detail = 'Your ID and a selfie matched. Landlords see only that you’re verified.';
    const btn = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      btn.disabled = true;
      try {
        if (kind === 'income' || dirty.on) { await ctx.api.saveRenterProfile(p); dirty.on = false; }
        const r = await ctx.api.verify(kind);
        if (r.redirect) { location.href = r.redirect; return; }
        toast(ctx.api.mode === 'demo' ? `${title}: verified (demo)` : `${title}: verified`);
        await ctx.refresh(); ctx.rerender();
      } catch (e) { toast(errorText(e)); btn.disabled = false; }
    } }, action);
    return h('div', { class: 'item' },
      h('span', { style: `color:${done ? 'var(--ok)' : 'var(--ink-2)'}` }, icon(done ? 'shield' : kind === 'income' ? 'money' : kind === 'credit' ? 'doc' : 'user')),
      h('div', { class: 'grow' }, h('div', {}, title), h('div', { class: 'muted' }, detail)),
      done ? h('span', { class: 'tag ok' }, icon('check'), 'Verified') : pending ? h('span', { class: 'tag' }, 'Checking') : btn);
  };

  const steps = ['identity', 'credit', 'income'].filter((k) => verif[k]?.status === 'verified').length + (p.fullName.trim() ? 1 : 0);
  page.append(h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Renter profile'),
    h('p', { class: 'muted' }, 'Build it once and apply anywhere on Lintel with one tap. You decide what landlords see beyond the basics their standards need.')),
    h('span', { class: 'tag' }, `${steps} of 4 steps done`)));
  if (ctx.api.mode === 'demo') page.append(h('div', { class: 'note' }, h('p', {}, h('strong', {}, 'Demo mode. '), 'Checks finish instantly with made-up results. With a backend connected, ID is checked by Stripe Identity and credit by a licensed screening company.')));

  const form = h('form', { id: 'rp', onsubmit: async (e) => {
    e.preventDefault();
    try { await ctx.api.saveRenterProfile(p); dirty.on = false; toast('Changes saved'); ctx.rerender(); } catch (ex) { toast(errorText(ex)); }
  } });
  page.append(form);

  form.append(
    h('div', { class: 'group-title' }, h('h2', {}, 'About you'), vis('shared')),
    h('div', { class: 'group' },
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Full legal name', input('fullName', { autocomplete: 'name', maxlength: 100 }), 'As on your ID. Landlords see it on applications.'))),
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Email', input('email', { type: 'email', autocomplete: 'email', maxlength: 200 }), 'Only you. Landlords reach you through Lintel messages.')))),

    h('div', { class: 'group-title' }, h('h2', {}, 'Checks'), vis('shared')),
    h('div', { class: 'group' },
      checkRow('identity', 'ID', 'A photo of your ID and a selfie. Images and numbers are never shown to landlords.', 'Verify ID'),
      checkRow('credit', 'Credit report', 'One soft check, reused for 30 days with every landlord. It doesn’t affect your score.', 'Get report'),
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Monthly income before tax', input('monthlyIncome', { type: 'number', inputmode: 'numeric', min: 0, step: 100 }), 'From pay stubs or an offer letter. Change it and you’ll verify again.'))),
      checkRow('income', 'Income', 'Checked against pay stubs or an offer letter.', 'Verify income')),

    h('div', { class: 'group-title' }, h('h2', {}, 'Household'), vis('shared')),
    h('div', { class: 'group' },
      h('div', { class: 'item' }, h('div', { class: 'grow' }, stepper('People living there', p.occupants, { min: 1, max: 12, onChange: (v) => set('occupants', v), sub: 'Including you' }))),
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Move-in date', input('moveIn', { type: 'date' })))),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, stepper('Cats', p.cats, { min: 0, max: 5, onChange: (v) => set('cats', v) }))),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, stepper('Dogs', p.dogs, { min: 0, max: 5, onChange: (v) => set('dogs', v), sub: 'Assistance animals aren’t pets. Don’t count them.' }))),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', {}, 'Someone in the household smokes')), toggle({ checked: p.smoker, onchange: (e) => set('smoker', e.target.checked) }))),

    h('div', { class: 'group-title' }, h('h2', {}, 'Rent help'), vis('shared')),
    h('div', { class: 'group' },
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', {}, 'I have a housing voucher or rent subsidy'), h('div', { class: 'muted' }, 'Every listing on Lintel accepts them. Your income is measured against your share of rent.')), toggle({ checked: p.subsidy, onchange: (e) => set('subsidy', e.target.checked) })),
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Subsidy per month', input('subsidyAmount', { type: 'number', inputmode: 'numeric', min: 0, step: 50 })))),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', {}, 'Offer other proof of payment instead of a credit score'), h('div', { class: 'muted' }, 'California lets renters with a subsidy show bank statements or payment history instead.')), toggle({ checked: p.altProofOfPayment, onchange: (e) => set('altProofOfPayment', e.target.checked) }))),

    h('div', { class: 'group-title' }, h('h2', {}, 'Lifestyle'), vis('choose')),
    h('p', { class: 'muted dense', style: 'margin:-4px 0 12px' }, 'Landlords can’t require any of this. Turn on what you’d like them to see.'),
    h('div', { class: 'group' },
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Job or school', input('employer', { maxlength: 100, placeholder: 'Intern at an electric car company' }))), share('employer')),
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Daily schedule', lifestyle('schedule', { placeholder: 'Early riser, out by 8' }))), share('schedule')),
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('At home', lifestyle('social', { placeholder: 'Quiet, cook most nights' }))), share('social')),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', {}, 'I work from home'), h('div', { class: 'muted' }, 'Share it to tell landlords either way.')), toggle({ checked: p.lifestyle.wfh, onchange: (e) => { p.lifestyle.wfh = e.target.checked; dirty.on = true; } }), share('wfh')),
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Guests', lifestyle('guests', { placeholder: 'Family visits a few times a year' }))), share('guests')),
      h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Note to landlords', h('textarea', { maxlength: 400, oninput: (e) => { p.lifestyle.about = e.target.value; dirty.on = true; } }, p.lifestyle.about || ''))), share('about'))),

    h('div', { class: 'group-title' }, h('h2', {}, 'Budget'), vis('private')),
    h('div', { class: 'group' }, h('div', { class: 'item start' }, h('div', { class: 'grow' }, field('Most you want to spend a month', input('budget', { type: 'number', inputmode: 'numeric', min: 0, step: 50 }), 'Used only to sort your search. Never shown to landlords.')))),

    h('div', { class: 'group-title' }, h('h2', {}, 'What Lintel never asks')),
    h('div', { class: 'note' }, h('p', {}, 'Race, religion, national origin, citizenship or immigration status, family status or children, disability, sex, sexual orientation, gender identity, age, or how you’ll pay beyond income and vouchers. Landlords on Lintel can’t ask about these in messages either.')),

    h('div', { class: 'savebar' }, h('span', { class: 'muted' }, 'Changes apply to applications you send from now on.'), saveBar));
}
