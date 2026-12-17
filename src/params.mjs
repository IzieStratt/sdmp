// SPDX-License-Identifier: AGPL-3.0-only
// Observed request parameters. Slack's client defines API calls as "fetchers":
//   en=(0,S.r)("slackbotProjectsCreateFetcher","slackbot.projects.create")
// and the arguments appear where the fetcher variable is called: en({name:t,channel_id:n,...r}).
// This collects the object-literal keys passed at those call sites. Keys are REAL (seen in Slack's own code) but the set is
// partial: spread args (...r), computed keys, and values built elsewhere are not visible, and nothing says which are required.

const FETCHER_RE = /(?:^|[,;{}(\s])([A-Za-z_$][\w$]*)=\(0,[\w$.]+(?:\([^()]*\))?[\w$.]*\)\("([A-Za-z0-9_]+(?:Fetcher|Api|Request))","([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9_]*){1,6})"/g;

// Index of the matching close brace for the open brace at `start`, skipping strings, templates and regex-ish noise.
function matchBrace(s, start) {
  let depth = 0, quote = null;
  for (let i = start; i < s.length && i < start + 4000; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (quote === '`' && ch === '$' && s[i + 1] === '{') { const j = matchBrace(s, i + 1); if (j < 0) return -1; i = j; }
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return i;
  }
  return -1;
}

// Top-level `key:value`, shorthand `key`, and quoted `"key":value` entries of an object literal body. Spread entries are skipped.
function topLevelKeys(body) {
  const keys = [];
  let depth = 0, quote = null, start = 0;
  const flush = (end) => {
    const part = body.slice(start, end).trim();
    start = end + 1;
    if (!part || part.startsWith('...')) return;
    const m = part.match(/^(?:"([A-Za-z_][\w.-]*)"|'([A-Za-z_][\w.-]*)'|([A-Za-z_$][\w$]*))\s*(?::([\s\S]*))?$/);
    if (!m) return; // computed [k]: v, methods, etc.
    keys.push({ key: m[1] ?? m[2] ?? m[3], value: (m[4] ?? '').trim() });
  };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{' || ch === '[' || ch === '(') depth++;
    else if (ch === '}' || ch === ']' || ch === ')') depth--;
    else if (ch === ',' && depth === 0) flush(i);
  }
  flush(body.length);
  return keys;
}

// Very rough type hint from the value expression; 'unknown' unless the literal is obvious.
function typeHint(v) {
  if (/^(!0|!1|true|false)$/.test(v)) return 'boolean';
  if (/^-?\d+(\.\d+)?$/.test(v)) return 'number';
  if (/^("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)$/.test(v)) return 'string';
  if (/^\[/.test(v)) return 'array';
  if (/^\{/.test(v)) return 'object';
  return 'unknown';
}

const IGNORE_KEYS = new Set(['token', 'cache', 'signal', 'abortSignal', 'meta', 'metadata']);

// Returns Map<method, Map<key, {sites:number, types:Set<string>}>>. A method with call sites but no keyed args maps to an empty Map.
export function extractParams(js) {
  const out = new Map();
  const vars = new Map(); // variable -> method (last definition wins within one chunk)
  for (const m of js.matchAll(FETCHER_RE)) vars.set(m[1], m[3]);
  for (const [v, method] of vars) {
    const keys = out.get(method) ?? new Map();
    out.set(method, keys);
    // only the dispatch form  d(fetcher({...}))  - bare  fetcher({...})  is usually a reused local name in another scope
    const call = new RegExp(`(?<![\\w$])[A-Za-z_$][\\w$]*\\(${v.replace(/\$/g, '\\$')}\\(\\{`, 'g');
    for (const c of js.matchAll(call)) {
      const open = c.index + c[0].length - 1;
      const close = matchBrace(js, open);
      if (close < 0) continue;
      for (const { key, value } of topLevelKeys(js.slice(open + 1, close))) {
        if (IGNORE_KEYS.has(key)) continue;
        const e = keys.get(key) ?? { sites: 0, types: new Set() };
        e.sites++; e.types.add(typeHint(value));
        keys.set(key, e);
      }
    }
  }
  return out;
}

// Fold one chunk's result into the running total.
export function mergeParams(total, part) {
  for (const [method, keys] of part) {
    const t = total.get(method) ?? new Map();
    total.set(method, t);
    for (const [k, e] of keys) {
      const x = t.get(k) ?? { sites: 0, types: new Set() };
      x.sites += e.sites; e.types.forEach((ty) => x.types.add(ty));
      t.set(k, x);
    }
  }
  return total;
}

// JSON-friendly: { key: { sites, type } } with a single type when all hints agree, else 'unknown'.
export function serializeParams(keys) {
  const out = {};
  for (const [k, e] of [...keys].sort((a, b) => b[1].sites - a[1].sites || a[0].localeCompare(b[0]))) {
    const known = [...e.types].filter((t) => t !== 'unknown');
    out[k] = { sites: e.sites, type: known.length === 1 && e.types.size === 1 ? known[0] : 'unknown' };
  }
  return out;
}

// Fetchers called from other modules. The defining module exports the fetcher under a minified key:
//   AH2W:(function(e,t,a){let l=(0,a("aMNR").r)("foldersItemsAddFetcher","folders.items.add");a.d(t,{},{Qz:l})})
// and another module imports it and calls the key:  t1=t("AH2W") ... p((0,t1.Qz)({reason:"...",folderId:i.id,fileIds:[l]}))
// Export keys are per module and collide freely, so a call only counts when its import alias resolves to the module that
// exports that key for a fetcher. Importer and exporter are often in different chunks, so calls and exports are collected
// across the whole crawl and joined in finishModuleParams.
import { modules } from './extras.mjs';

const EXPORT_MAP_RE = /[\w$]\.d\([\w$]+,\{([^{}]*)\}(?:,\{([^{}]*)\})?\)/g;
const EXPORT_ENTRY_RE = /(?:^|,)\s*"?([\w$]+)"?\s*:\s*(?:\(\)\s*=>\s*|function\s*\(\)\s*\{\s*return\s+)?([\w$]+)/g;
const MOD_IMPORT_RE = /(?<![\w$.])([\w$]+)=[\w$]\((?:"([^"\\]+)"|(\d+))\)/g;
const XCALL_RE = /\(0,(?:([\w$]+)|[\w$]\((?:"([^"\\]+)"|(\d+))\))\.([\w$]+)\)\(\{/g;

// modules() only tries the gantry `id:(function(e,t,a){` shape on large files, so a small gantry chunk can come back as one lump
// (every export then pointing at the last fetcher). Use whichever split finds more modules.
const GANTRY_HEAD_RE = /(?:^|[,{])\s*("[^"\\]{4}"|[A-Za-z0-9_$]{4})\s*:\s*\(function\s*\(\w(?:,\w){0,2}\)\s*\{/g; // all-lowercase ids too (kmwy:)
function moduleList(js) {
  const found = modules(js);
  const heads = [...js.matchAll(GANTRY_HEAD_RE)];
  if (heads.length <= found.length) return found;
  return heads.map((m, i) => ({ id: m[1].replace(/^"|"$/g, ''), src: js.slice(m.index, heads[i + 1]?.index ?? js.length) }));
}

export const emptyModuleParams = () => ({ exports: new Map(), calls: new Map() });

export function scanModuleParams(js, acc) {
  if (!js.includes('Fetcher",') && !js.includes('(0,')) return acc;
  for (const { id, src } of moduleList(js)) {
    if (src.includes('Fetcher",')) {
      // a variable name can be reused by several fetchers in one lump, so an export takes the nearest definition before it
      const defs = [...src.matchAll(FETCHER_RE)].map((m) => ({ v: m[1], method: m[3], at: m.index }));
      if (defs.length) for (const m of src.matchAll(EXPORT_MAP_RE)) for (const body of [m[1], m[2]]) {
        for (const e of (body ?? '').matchAll(EXPORT_ENTRY_RE)) {
          const def = defs.findLast((d) => d.v === e[2] && d.at < m.index);
          if (def) acc.exports.set(`${id}.${e[1]}`, def.method);
        }
      }
    }
    if (!src.includes('(0,')) continue;
    const alias = new Map([...src.matchAll(MOD_IMPORT_RE)].map((m) => [m[1], m[2] ?? m[3]]));
    for (const c of src.matchAll(XCALL_RE)) {
      const mod = c[1] ? alias.get(c[1]) : (c[2] ?? c[3]);
      if (!mod) continue;
      const open = c.index + c[0].length - 1, close = matchBrace(src, open);
      if (close < 0) continue;
      const keys = topLevelKeys(src.slice(open + 1, close)).filter(({ key }) => !IGNORE_KEYS.has(key));
      if (!keys.length) continue;
      const target = `${mod}.${c[4]}`;
      const list = acc.calls.get(target) ?? [];
      list.push(keys.map(({ key, value }) => [key, typeHint(value)]));
      acc.calls.set(target, list);
    }
  }
  return acc;
}

// Map<method, Map<key, {sites, types}>> for the calls whose target module.key exports a fetcher; same shape as extractParams.
export function finishModuleParams(acc) {
  const out = new Map();
  for (const [target, sites] of acc.calls) {
    const method = acc.exports.get(target);
    if (!method) continue;
    const t = out.get(method) ?? new Map();
    out.set(method, t);
    for (const keys of sites) for (const [k, ty] of keys) {
      const e = t.get(k) ?? { sites: 0, types: new Set() };
      e.sites++; e.types.add(ty); t.set(k, e);
    }
  }
  return out;
}
