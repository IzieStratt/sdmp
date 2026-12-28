#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Names other people found that the miner does not list. Sources are src/community.json, hand-written (with credit and whether
// the current bundle has each name); this writes them to build/community.txt as "<category>: <value>" lines, kept apart from
// the mined lists so those only ever say what the miner itself read.
//
//   node src/community.mjs      rewrite build/community.txt after editing the source
import fs from 'node:fs';

export function communityLines(file) {
  const lines = new Set();
  for (const { entries } of JSON.parse(fs.readFileSync(file, 'utf8')).sources) {
    for (const [category, list] of Object.entries(entries)) for (const { name } of list) lines.add(`${category}: ${name}`);
  }
  return [...lines].sort();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.writeFileSync('build/community.txt', communityLines('src/community.json').join('\n') + '\n');
}
