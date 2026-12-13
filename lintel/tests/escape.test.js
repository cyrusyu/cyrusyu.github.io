import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc } from '../js/escape.js';

test('esc neutralizes markup and attribute breakouts', () => {
  assert.equal(esc('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(esc('a" onload="x'), 'a&quot; onload=&quot;x');
  assert.equal(esc("it's & more"), 'it&#39;s &amp; more');
  assert.equal(esc(undefined), '');
});
