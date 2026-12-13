import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkMessageText } from '../js/rules/messages.js';
import { LISTING_RULES, MESSAGE_RULES, toJsRegex, toPgRegex } from '../js/rules/fairHousingRules.js';

const traits = (t) => checkMessageText(t).map((f) => f.trait);

test('landlord questions about protected traits are caught', () => {
  assert.deepEqual(traits('Do you have kids?'), ['familial status']);
  assert.deepEqual(traits('Hi! Are you married?'), ['marital status']);
  assert.deepEqual(traits('Where are you from originally?'), ['national origin']);
  assert.deepEqual(traits('Do you use Section 8?'), ['source of income']);
  assert.deepEqual(traits('What church do you go to?'), ['religion']);
  assert.deepEqual(traits('Are you a US citizen?'), ['citizenship / immigration status']);
  assert.deepEqual(traits('How old are you?'), ['age']);
  assert.deepEqual(traits('Do you have a disability?'), ['disability']);
});

test('ordinary rental questions pass', () => {
  for (const t of ['Is Tuesday at 5 good for a tour?', 'How many people will live there?', 'Do you have pets?', 'When would you like to move in?', 'Are you from the internship program at Stanford?']) {
    assert.deepEqual(checkMessageText(t), [], t);
  }
});

test('rule lists are plain data with trait and reason', () => {
  for (const r of [...LISTING_RULES, ...MESSAGE_RULES]) {
    assert.equal(typeof r.phrase, 'string');
    assert.ok(r.trait && r.why.length > 10);
  }
});

test('regex builders: JS and Postgres forms', () => {
  assert.equal(toJsRegex('no kids').source, '\\bno[\\s\\-]+kids\\b');
  assert.equal(toPgRegex('no kids'), '\\yno[[:space:]-]+kids\\y');
});
