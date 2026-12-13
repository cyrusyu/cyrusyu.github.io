// The database and the browser must flag the same wording. Runs a corpus through both.
import { execFileSync } from 'node:child_process';
import { checkListingText } from '../../js/rules/fairHousing.js';
import { checkMessageText } from '../../js/rules/messages.js';

const corpus = {
  listing: ['No kids, no Section 8!', 'NO  CHILDREN please', 'no section-8', 'Adults only building', 'Perfect for a single professional',
    'Christian household', 'English speakers only', 'No wheelchairs', 'Must be a US citizen', 'Kidney-shaped pool, no smoking',
    'Near Christian Ave park; family room', 'Male only', 'No students', 'White neighborhood', 'Quiet street near Caltrain', 'No vouchers accepted'],
  message: ['Do you have kids?', 'Are you married?', 'Where are you from originally?', 'Do you use Section 8?', 'What church do you go to?',
    'Are you a US citizen?', 'How old are you?', 'Is Tuesday at 5 good for a tour?', 'Do you have pets?', 'Are you from the internship program?'],
};
const args = ['-h', process.env.PGHOST || '/tmp', '-p', process.env.PGPORT || '54329', '-U', 'postgres', '-d', 'lintel_test', '-tA', '-X'];
let bad = 0;
for (const [kind, texts] of Object.entries(corpus)) {
  for (const t of texts) {
    const js = (kind === 'listing' ? checkListingText(t) : checkMessageText(t)).map((f) => f.trait).sort().join(',');
    const sql = execFileSync('psql', [...args, '-c', `select coalesce(string_agg(trait, ',' order by trait), '') from fair_housing_findings($q$${t}$q$, '${kind}')`]).toString().trim();
    if (js !== sql) { bad++; console.error(`MISMATCH [${kind}] "${t}": js=${js} sql=${sql}`); }
  }
}
if (bad) process.exit(1);
console.log('rules agree on', Object.values(corpus).flat().length, 'samples');
