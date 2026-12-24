// SPDX-License-Identifier: AGPL-3.0-only
// Where each Lottie animation in the client lives on Slack's CDN, so the feed site can play it (build/lottie.json: name -> file, relative
// to meta.json's cdn). A name in lottie-animations.txt is either the webpack chunk's name or the JSON file's, so both are recorded.
// the same hash and locale stripping as the lottie-animations list (src/upstream/catalogs.js), so its names are keys here
const LOCALE = /(?<![A-Za-z])(?:[a-z]{2}-(?:[A-Z]{2}|LA|419)|zh-Hans|zh-Hant)(?![A-Za-z])/g;
const norm = (f) => f.replace(/(?:-[0-9a-f]{7}|\.[0-9a-f]{8}|\.[0-9a-f]{16})(?=(?:\.bin)?\.[a-z0-9]+$)/, '').replace(LOCALE, '{locale}');

const CHUNK = /\.push\(\[\["(lottie-[^"]+)"\]/;
const FILE = /\.p\+"(lottie-[^"?#\\]+\.json)"/g;

export function scanLottie(js, out) {
  if (!js.includes('.p+"lottie-')) return out;
  const files = [...js.matchAll(FILE)].map((m) => m[1]);
  for (const f of files) if (!out.has(norm(f)) || f.includes('en-US')) out.set(norm(f), f);
  // a chunk that is nothing but one pointer to its animation
  const chunk = js.length < 1000 && files.length === 1 && js.match(CHUNK)?.[1];
  if (chunk) out.set(norm(chunk), files[0]);
  return out;
}

// earlier names are kept, so an animation Slack removed can still be shown while the CDN has it
export function mergeLottie(prev, found) {
  return Object.fromEntries(Object.entries({ ...prev, ...Object.fromEntries(found) }).sort(([a], [b]) => (a < b ? -1 : 1)));
}
