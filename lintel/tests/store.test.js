import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadState, saveState, freshState, KEY } from '../js/store.js';

const mem = (init = {}) => { const m = { ...init }; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; }, m }; };

test('missing storage gives fresh state', () => {
  assert.deepEqual(loadState(mem()), freshState());
});

test('corrupt JSON gives fresh state', () => {
  assert.deepEqual(loadState(mem({ [KEY]: '{not json' })), freshState());
});

test('wrong shape gives fresh state merged over', () => {
  const s = loadState(mem({ [KEY]: JSON.stringify({ applications: 'oops' }) }));
  assert.deepEqual(s.applications, freshState().applications);
});

test('round trip keeps data', () => {
  const st = mem();
  const s = freshState();
  s.applications = [{ id: 'x' }];
  saveState(st, s);
  assert.deepEqual(loadState(st).applications, [{ id: 'x' }]);
});

test('storage that throws does not break the app', () => {
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  assert.deepEqual(loadState(bad), freshState());
  assert.doesNotThrow(() => saveState(bad, freshState()));
});

test('fresh passport never has a race field', () => {
  assert.equal('race' in freshState().passport, false);
});
