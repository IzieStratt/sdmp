// SPDX-License-Identifier: AGPL-3.0-only
// The feed site's animation previews and its gallery (animations.html). Files are played straight from Slack's CDN, which allows any origin.
import fs from 'node:fs';
import path from 'node:path';
import { esc } from './feed-lib.mjs';
import { pills } from './ui.mjs';

export const LOTTIE_CSS = `
      .lotties { display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: .75rem; margin: .5rem 0 1rem; padding: 0; list-style: none; }
      .lotties figure { margin: 0; }
      .lotties [data-lottie] { aspect-ratio: 1; display: grid; place-items: center; background: #fff; color: #555; border: 1px solid var(--fg); border-radius: .75rem; overflow: hidden; }
      .lotties figcaption { font: .75rem monospace; overflow-wrap: anywhere; margin-top: .25rem; }
      .lotties a { color: inherit; }`;
export const LOTTIE_SCRIPTS = '<script src="lottie-light.js"></script><script src="lottie-play.js"></script>';

export function loadLottie(dir = 'build') {
  try {
    const cdn = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).cdn;
    return { cdn, files: JSON.parse(fs.readFileSync(path.join(dir, 'lottie.json'), 'utf8')) };
  } catch { return { cdn: '', files: {} }; }
}

// one tile per animation file, however many names point at it
export function lottieGrid(names, { cdn, files }) {
  const byFile = new Map();
  for (const n of names) if (Object.hasOwn(files, n) && !byFile.has(files[n])) byFile.set(files[n], n);
  if (!byFile.size) return '';
  return `<ul class="lotties">${[...byFile].map(([f, n]) => {
    const url = esc(cdn + f), label = esc(n.replace(/^lottie-(gantry-v2-modern-(components-|primer-)?)?/, '').replace(/\.json$/, ''));
    return `<li><figure><div data-lottie="${url}" role="img" aria-label="${label}"></div><figcaption><a href="${url}">${label}</a></figcaption></figure></li>`;
  }).join('')}</ul>`;
}

export function publishLottie(site, data) {
  const names = Object.keys(data.files);
  if (!names.length) return false;
  for (const [from, to] of [['./vendor/lottie_light.min.js', 'lottie-light.js'], ['./vendor/lottie_light.LICENSE.md', 'lottie-light.LICENSE.md'], ['./lottie-client.js', 'lottie-play.js']]) fs.copyFileSync(new URL(from, import.meta.url), path.join(site, to));
  fs.writeFileSync(path.join(site, 'animations.html'), `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Slack animations</title>
    <meta name="description" content="Every Lottie animation in Slack's web client, playing.">
    <link rel="icon" href="/favicon.svg" type="image/svg+xml">
    <link rel="stylesheet" href="/style.css">
    <script src="/cdn/theme.js"></script>
    <style>${LOTTIE_CSS}</style>
  </head>
  <body>
    <main>
      <h1>Slack animations</h1>
      <p>Every Lottie animation the miner has seen in Slack's web client, played from Slack's CDN.</p>
      ${pills([['./', 'Changes feed']])}
      ${lottieGrid(names, data)}
    </main>
    ${LOTTIE_SCRIPTS}
  </body>
</html>
`);
  return true;
}
