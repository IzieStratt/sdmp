import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const EXTRACTORS = require('../src/upstream/api.js');
const e = EXTRACTORS.find((x) => x.key === 'webAdminRoutes');

test('webAdminRoutes: finds literal /admin and /manage paths, not lookalikes', () => {
  const got = new Set();
  e.run('x="/admin/roles";y=\'/manage/foo:bar\';z="/admin";w="/adminish";v="/channels/all"', (v) => got.add(v));
  assert.deepEqual(e.post([...got]), ['/admin', '/admin/roles', '/manage/foo:bar']);
});
