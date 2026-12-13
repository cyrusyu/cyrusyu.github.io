import test from 'node:test';
import assert from 'node:assert/strict';
import { safeStorage } from '../js/safeStorage.js';

test('falls back to one shared in-memory store when browser storage is blocked', () => {
  const blocked = {};
  Object.defineProperty(blocked, 'localStorage', { get() { throw new Error('SecurityError'); } });
  const a = safeStorage('localStorage', blocked);
  a.setItem('k', 1);
  assert.equal(a.getItem('k'), '1');
  assert.equal(safeStorage('localStorage', blocked).getItem('k'), '1');
  a.removeItem('k');
  assert.equal(a.getItem('k'), null);
});

test('uses real storage when it works', () => {
  const m = new Map();
  const real = { setItem: (k, v) => m.set(k, v), getItem: (k) => m.get(k) ?? null, removeItem: (k) => m.delete(k) };
  assert.equal(safeStorage('localStorage', { localStorage: real }), real);
});
