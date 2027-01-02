import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { LATEST_UPDATES, UPDATES } from '../../shared/news.ts';

const { version: current } = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
/** 2.10.0 comes after 2.9.0. */
const compare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

test('the newest update comes first, and none is ahead of the app', () => {
  for (const { version, date } of UPDATES) {
    assert.match(version, /^\d+\.\d+\.\d+$/);
    assert.ok(compare(version, current) <= 0, `${version} is not out yet`);
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(new Date(date).toISOString().slice(0, 10), date);
  }
  for (const [index, { version, date }] of UPDATES.slice(1).entries()) {
    assert.ok(compare(UPDATES[index]!.version, version) > 0, `${version} is in the wrong place`);
    assert.ok(UPDATES[index]!.date >= date, `${date} is in the wrong place`);
  }
});

test('every update has one to four short points, and the page shows three', () => {
  assert.equal(LATEST_UPDATES.length, 3);
  assert.deepEqual(LATEST_UPDATES, UPDATES.slice(0, 3));
  for (const { version, points } of UPDATES) {
    assert.ok(points.length >= 1 && points.length <= 4, version);
    for (const point of points) {
      assert.ok(point.length <= 140, `${version}: ${point.length} characters`);
      assert.match(point, /^\S.*\.$/);
      assert.doesNotMatch(point, /[–—"]/);
    }
  }
});
