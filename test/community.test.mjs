// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { communityLines } from '../src/community.mjs';

test('build/community.txt matches src/community.json', () => {
  assert.equal(fs.readFileSync('build/community.txt', 'utf8'), communityLines('src/community.json').join('\n') + '\n');
});
