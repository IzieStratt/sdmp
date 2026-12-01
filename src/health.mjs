// SPDX-License-Identifier: AGPL-3.0-only
// Did this run find everything it should? A mine run can "succeed" while a whole source is missing (an entry script no longer listed, a
// module that changed shape, a chunk that moved), which silently freezes whole categories. checkHealth() names those gaps; mine.mjs writes
// them to build/health.json and the workflow turns them into a GitHub issue plus a failed run.
const DROP = 0.7; // a category that loses more than 30% between builds is flagged
const MIN_PREV = 20; // ...but only once it had at least this many entries (tiny lists fluctuate)
const SPIKE = 1.1; // a run more than 10% above the baseline is a transient spike (extra entry scripts from one page), not the new normal

// The chunk baseline is the last normal count, not the last run: a spike (e.g. 3878 on 2026-11-30, against a usual ~3070) must not become the
// reference, or the next normal run reads as a drop.
export function nextChunksBaseline(prev, cur) {
  const base = prev?.chunksBaseline ?? prev?.chunks;
  if (!base || cur <= base * SPIKE) return cur;
  return base;
}

export function checkHealth(prev, cur) {
  const problems = [];
  if (!cur.entryScripts) problems.push('The public client page listed no entry scripts (modern.vendor, application, rollup-core_*, TS.web), so most of the client was not mined.');
  else if (cur.entryFetched < cur.entryScripts) problems.push(`Only ${cur.entryFetched} of ${cur.entryScripts} entry scripts could be fetched.`);
  if (cur.gantryPage === false) problems.push('The modern user agent no longer gets the gantry client page (no client-boot script or async chunk map): Slack probably raised its browser-version gate, so the boot bundle is not being mined.');
  if (!cur.iconGlyphs) problems.push('The icon glyph set was not found, so build/icons.json and the icons PDF were not refreshed.');
  if (!cur.experimentsSelector) problems.push('The experiments selector module was not found, so experiments were not refreshed.');
  if (prev?.apiMethods && cur.apiMethods < prev.apiMethods * 0.85) problems.push(`API methods dropped from ${prev.apiMethods} to ${cur.apiMethods}.`);
  const chunkBase = prev?.chunksBaseline ?? prev?.chunks;
  if (chunkBase && cur.chunks < chunkBase * 0.8) problems.push(`Chunks fetched dropped from ${chunkBase} to ${cur.chunks}.`);
  for (const [cat, before] of Object.entries(prev?.mined ?? {})) {
    if (!(before >= MIN_PREV)) continue;
    const now = cur.mined?.[cat] ?? 0;
    if (now < before * DROP) problems.push(`${cat} dropped from ${before} to ${now}.`);
  }
  return problems;
}
