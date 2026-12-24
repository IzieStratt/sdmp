import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeLottie, scanLottie } from '../src/lottie.mjs';
import { lottieGrid } from '../src/lottie-page.mjs';

const pointer = '"use strict";(globalThis.rspackChunkGantryV2||=[]).push([["lottie-folder-open.json"],{ab:(function(a,t,s){a.exports=s.p+"lottie-gantry-v2-modern-x-folder-open.487f642b.json"})}]);';

test('a pointer chunk records both its own name and the file name, without the hash', () => {
  const found = scanLottie(pointer, new Map());
  assert.deepEqual(mergeLottie({ 'lottie-old.json': 'lottie-old.11111111.json' }, found), {
    'lottie-folder-open.json': 'lottie-gantry-v2-modern-x-folder-open.487f642b.json',
    'lottie-gantry-v2-modern-x-folder-open.json': 'lottie-gantry-v2-modern-x-folder-open.487f642b.json',
    'lottie-old.json': 'lottie-old.11111111.json',
  });
});

test('one tile per file, and unknown or prototype names draw nothing', () => {
  const data = { cdn: 'https://cdn.test/', files: { a: 'lottie-a.json', b: 'lottie-a.json' } };
  const html = lottieGrid(['a', 'b', 'missing', 'constructor'], data);
  assert.equal(html.match(/data-lottie="https:\/\/cdn\.test\/lottie-a\.json"/g).length, 1);
  assert.equal(lottieGrid(['missing'], data), '');
});
