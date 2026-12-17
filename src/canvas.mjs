// SPDX-License-Identifier: AGPL-3.0-only
// Canvases and the realtime socket: what a client that talks to Slack without the web client needs to copy, read from the web client.
// Pure functions over one chunk's text; they run per chunk and merge by set union, like extras.mjs.
//
//   canvas-protos      every protobuf message the canvas (Quip) editor ships, one line per field: `proto.x.Msg: 3 name type[ repeated]`.
//                      The client carries two descriptor shapes: a compact string (`"Gproto.handlers.LoadDocumentVersion.Request109thread_id9..."`)
//                      and an object (`{0:{fullName_:"proto.section.Section"},1:{name_:"type",fieldType_:14},...}`). Both are decoded.
//   canvas-handlers    `/-/call-handler` handler ids: `LoadDocumentVersion=114` (a Request class carries `static{this.ENUM=114}`).
//   canvas-routes      the canvas document endpoints the editor posts to (`/-/load-data`, `/-/edit-document`, ...), relative to
//                      https://<workspace>.slack.com/canvas.
//   rtm-outgoing       frames the client writes on the realtime socket: `presence_sub: ids`, `subscription_update: ids, subtype`, plus
//                      the subscription subtypes (`subscription_update/user_change_subscribe_request`) and `ping`.
//   gateway-url        query parameters getSocketUrl() puts on the socket URL (`url: gateway_server`) and the keys of its start_args
//                      (`start_args: agent_version`).
// Lists are what the code says at the time of the build; the server can accept more.

import { modules } from './extras.mjs';

const B36 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
// protobuf FieldDescriptorProto.Type numbers
const TYPES = { 1: 'double', 2: 'float', 3: 'int64', 4: 'uint64', 5: 'int32', 6: 'fixed64', 7: 'fixed32', 8: 'bool', 9: 'string', 10: 'group', 11: 'message', 12: 'bytes', 13: 'uint32', 14: 'enum', 15: 'sfixed32', 16: 'sfixed64', 17: 'sint32', 18: 'sint64' };
const LABELS = { 0: '', 1: ' repeated', 2: ' required' };

export const emptyCanvas = () => ({ 'canvas-protos': new Set(), 'canvas-handlers': new Set(), 'canvas-routes': new Set(), 'rtm-outgoing': new Set(), 'gateway-url': new Set(), sendKeys: new Map(), frames: [] });

// Compact descriptor: <name length, base62 char><name> then per field <number><label><name length><name><type>[<ref> when type is message/enum].
// Returns null unless the whole string decodes, so a format change yields nothing rather than garbage.
export function decodeCompact(s) {
  const n = B36.indexOf(s[0]);
  if (n < 6 || !s.startsWith('proto.', 1)) return null;
  const name = s.slice(1, 1 + n), rest = s.slice(1 + n), fields = [];
  let i = 0;
  while (i < rest.length) {
    const num = B36.indexOf(rest[i]), label = rest[i + 1], len = B36.indexOf(rest[i + 2]);
    if (num < 1 || !(label in LABELS) || len < 1) return null;
    const fname = rest.slice(i + 3, i + 3 + len), t = B36.indexOf(rest[i + 3 + len]);
    if (!/^[a-z_][a-z0-9_]*$/.test(fname) || !TYPES[t]) return null;
    i += 4 + len + (t === 11 || t === 14 ? 1 : 0);
    fields.push({ num, name: fname, type: TYPES[t], label: LABELS[label] });
  }
  return i === rest.length ? { name, fields } : null;
}

const OBJ_HEAD = /([\w$]+)=\{0:\{fullName_:"(proto\.[\w.]+)"\}/g;
const OBJ_FIELD = /^,(\d+):\{name_:"([a-z_][a-z0-9_]*)"(,repeated_:!0)?,fieldType_:(\d+)[^{}]*\}/;
function decodeObject(js, at) {
  const fields = [];
  let i = at;
  for (;;) {
    const m = OBJ_FIELD.exec(js.slice(i, i + 400));
    if (!m) break;
    fields.push({ num: Number(m[1]), name: m[2], type: TYPES[m[4]] ?? `type${m[4]}`, label: m[3] ? ' repeated' : '' });
    i += m[0].length;
  }
  return fields;
}

const fieldLine = (msg, f) => `${msg}: ${f.num} ${f.name} ${f.type}${f.label}`;

// the function body that starts at `function name(`, by brace matching (strings are rare enough in these bodies to ignore)
function fnBody(js, name) {
  const at = js.indexOf(`function ${name}(`);
  if (at < 0) return null;
  const open = js.indexOf('{', js.indexOf(')', at));
  let d = 0;
  for (let i = open; i < js.length && i < open + 6000; i++) { if (js[i] === '{') d++; else if (js[i] === '}' && --d === 0) return js.slice(open, i + 1); }
  return null;
}

export function scanCanvas(js, acc) {
  if (js.includes('proto.')) {
    // descriptor variables are reused between modules (and between scopes in one), so a handler id is joined with a descriptor of the
    // same module, and only with a proto.handlers.*.Request one
    for (const { src } of js.includes('static{this.ENUM=') ? modules(js) : [{ src: js }]) {
      const handlerVars = new Map();
      for (const m of src.matchAll(/([\w$]+)="([0-9A-Za-z]proto\.[^"\\]+)"/g)) {
        const d = decodeCompact(m[2]);
        if (!d) continue;
        if (/^proto\.handlers\.[\w.]+\.Request$/.test(d.name)) handlerVars.set(m[1], d.name);
        acc['canvas-protos'].add(`${d.name}:`); // messages with no fields still exist
        for (const f of d.fields) acc['canvas-protos'].add(fieldLine(d.name, f));
      }
      for (const m of src.matchAll(OBJ_HEAD)) {
        if (/^proto\.handlers\.[\w.]+\.Request$/.test(m[2])) handlerVars.set(m[1], m[2]);
        acc['canvas-protos'].add(`${m[2]}:`);
        for (const f of decodeObject(src, m.index + m[0].length)) acc['canvas-protos'].add(fieldLine(m[2], f));
      }
      for (const m of src.matchAll(/get\$Descriptor\([\w$.]+\.Request,([\w$]+)\)\}static\{this\.ENUM=(\d+)\}/g)) {
        const h = handlerVars.get(m[1])?.match(/^proto\.handlers\.([\w.]+)\.Request$/);
        if (h) acc['canvas-handlers'].add(`${h[1]}=${m[2]}`);
      }
    }
  }
  if (js.includes('"/-/') || js.includes('`/-/')) {
    for (const m of js.matchAll(/["`](\/-\/[a-z][a-z0-9-]*(?:\/(?:[a-z0-9-]+|\$\{[^}`]{1,40}\}))*)["`]/g)) acc['canvas-routes'].add(m[1].replace(/\$\{[^}]+\}/g, '{}'));
  }
  // the socket send thunk: whichever export is called with {type:"presence_sub"} (its minified key is kept per build), see finishCanvas
  for (const m of js.matchAll(/\(0,[\w$]+\.([\w$]+)\)\(\{([^{}]{0,300})\}/g)) {
    const type = m[2].match(/(?:^|,)type:"([a-z][\w.-]*)"/)?.[1];
    if (!type) continue;
    if (type === 'presence_sub') acc.sendKeys.set(m[1], (acc.sendKeys.get(m[1]) ?? 0) + 1);
    acc.frames.push({ key: m[1], type, keys: objectKeys(m[2]) });
  }
  // frames sent through the gateway-server request helper (subscription_update, flannel) and the socket's own ping
  for (const m of js.matchAll(/message:\{type:([\w$]+|"[a-z][\w.-]*"),subtype:[\w$]+,(?:ids:[\w$]+|\.\.\.[\w$]+)\}/g)) {
    const type = m[1].startsWith('"') ? m[1].slice(1, -1)
      : [...js.slice(Math.max(0, m.index - 3000), m.index).matchAll(new RegExp(`[,; ]${m[1].replace(/\$/g, '\\$')}="([a-z][\\w.-]*)"`, 'g'))].pop()?.[1];
    if (type) acc['rtm-outgoing'].add(`${type}: ${m[0].includes('ids:') ? 'ids, subtype' : 'subtype, <method args>'}`);
  }
  for (const m of js.matchAll(/"([a-z][a-z0-9_]*_(?:un)?subscribe_request)"/g)) acc['rtm-outgoing'].add(`subscription_update/${m[1]}`);
  if (/this\.send\(\{type:"ping"\}\)/.test(js)) acc['rtm-outgoing'].add('ping');
  // the socket URL: query parameters, then the start_args object (literal keys and `t.key=` additions)
  for (const fn of ['getSocketUrl', 'setFlannelSpecificParams']) {
    for (const m of fnBody(js, fn)?.matchAll(/\(0,[\w$]+\.[\w$]+\)\([\w$]+,"([a-z][a-z0-9_]*)"/g) ?? []) acc['gateway-url'].add(`url: ${m[1]}`);
  }
  for (const fn of ['getDefaultStartArgs', 'getFlannelSpecificStartArgs']) {
    for (const m of fnBody(js, fn)?.matchAll(/[{,]([a-z][a-z0-9_]*):|[\w$]\.([a-z][a-z0-9_]*)=(?!=)/g) ?? []) acc['gateway-url'].add(`start_args: ${m[1] ?? m[2]}`);
  }
  if (fnBody(js, 'getSocketUrlFromState')?.includes('org_wide_aware:!0')) acc['gateway-url'].add('start_args: org_wide_aware');
  return acc;
}

const objectKeys = (body) => [...new Set([...body.matchAll(/(?:^|,)([A-Za-z_$][\w$]*)(?=:|,|$)/g)].map((m) => m[1]).filter((k) => k !== 'type'))].sort();

// joins what needs the whole build (the send thunk's key) and returns the categories to write
export function finishCanvas(acc) {
  const key = [...acc.sendKeys].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (key) {
    const byType = new Map();
    for (const f of acc.frames) if (f.key === key) byType.set(f.type, new Set([...(byType.get(f.type) ?? []), ...f.keys]));
    for (const [type, keys] of byType) acc['rtm-outgoing'].add(`${type}: ${[...keys].sort().join(', ')}`.replace(/: $/, ':'));
  }
  const out = {};
  for (const c of ['canvas-protos', 'canvas-handlers', 'canvas-routes', 'rtm-outgoing', 'gateway-url']) out[c] = [...acc[c]].sort();
  return out;
}
