// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractParams, mergeParams, serializeParams } from '../src/params.mjs';

const chunk = `let en=(0,S.r)("slackbotProjectsCreateFetcher","slackbot.projects.create");
async function go(){let e=await a(en({reason:"slackbot-ai-project-create",name:O,description:B||void 0,systemPrompt:V,...rest}));}
function local(){en({key:J,projectId:1})}`;

test('collects keys from the dispatch call site only', () => {
  const m = extractParams(chunk).get('slackbot.projects.create');
  assert.deepEqual([...m.keys()].sort(), ['description', 'name', 'reason', 'systemPrompt']);
  assert.equal(m.get('reason').types.has('string'), true);
});

test('handles imported fetchers, quoted keys, shorthand and nested braces', () => {
  const js = `t5=(0,n("YTsv").r)("clientCodeChannelsMergePullRequestFetcher","client.codeChannels.mergePullRequest");x=await d(t5({channelId:c,"pr_url":u,headSha,opts:{a:1,b:[1,2]},n:3}))`;
  const m = extractParams(js).get('client.codeChannels.mergePullRequest');
  assert.deepEqual([...m.keys()].sort(), ['channelId', 'headSha', 'n', 'opts', 'pr_url']);
  assert.equal(serializeParams(m).n.type, 'number');
  assert.equal(serializeParams(m).opts.type, 'object');
});

test('mergeParams sums call sites across chunks', () => {
  const a = extractParams(`z=(0,S.r)("aFetcher","a.b");q(z({k:1}))`);
  const b = extractParams(`z=(0,S.r)("aFetcher","a.b");q(z({k:2,j:!0}))`);
  const t = mergeParams(new Map(), a); mergeParams(t, b);
  assert.equal(t.get('a.b').get('k').sites, 2);
  assert.equal(serializeParams(t.get('a.b')).j.type, 'boolean');
});

// --- fetchers called from another module (shapes from Slack's gantry client, build 5fa0293407af) ---
import { emptyModuleParams, finishModuleParams, scanModuleParams } from '../src/params.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const exporter = `(globalThis.rspackChunkGantryV2||=[]).push([["x"],{AH2W:(function(e,t,a){let l=(0,a("aMNR").r)("foldersItemsAddFetcher","folders.items.add");a.d(t,{},{Qz:l})}),QPSH:(function(e,t,a){let l=(0,a("aMNR").r)("aiAlphaSlackbotSkillsSetCanvasAsSkillFetcher","ai.alpha.slackbot.skills.setCanvasAsSkill");a.d(t,{},{qZ:l})}),kmwy:(function(e,t,a){let l=(0,a("aMNR").r)("aiAlphaSlackbotTasksGetColleagueAdoptionFetcher","ai.alpha.slackbot.tasks.getColleagueAdoption");a.d(t,{},{iq:l})})}]);`;
const importer = `(globalThis.rspackChunkGantryV2||=[]).push([["y"],{kRuF:(function(e,t,a){"use strict";var t1=a("AH2W"),G=a("QPSH"),Z=a("ZZZZ");async function go(){await p((0,t1.Qz)({reason:"duplicate-skill-set-items",folderId:i.id,fileIds:[l,...t],token:x}));await h((0,G.qZ)({reason:"canvas_empty_state_create_skill",canvasFileId:t,setBoilerplate:!0}));(0,Z.Qz)({notAFetcher:1})}}),Bb12:(function(e,t,a){"use strict";var G=a("AH2W");(0,G.qZ)({wrongModule:1})})}]);`;

test('cross-module: a call counts only when its alias resolves to the module exporting that key for a fetcher', () => {
  const acc = emptyModuleParams();
  scanModuleParams(importer, acc); scanModuleParams(exporter, acc); // order across chunks does not matter
  const r = finishModuleParams(acc);
  assert.deepEqual(Object.keys(serializeParams(r.get('folders.items.add'))).sort(), ['fileIds', 'folderId', 'reason']); // token ignored
  assert.deepEqual(serializeParams(r.get('ai.alpha.slackbot.skills.setCanvasAsSkill')), { canvasFileId: { sites: 1, type: 'unknown' }, reason: { sites: 1, type: 'string' }, setBoilerplate: { sites: 1, type: 'boolean' } });
  assert.equal(r.has('ai.alpha.slackbot.tasks.getColleagueAdoption'), false); // all-lowercase module id still split off, so QPSH.qZ is not misread as it
  assert.equal([...r.values()].some((k) => k.has('wrongModule') || k.has('notAFetcher')), false);
});

test('sync keeps names another pass added that the miner does not see, and stays stable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdmp-sync-'));
  const docs = path.join(dir, 'site/website/public/__subdomains/vs/redocumented/docs/data');
  fs.mkdirSync(docs, { recursive: true });
  const OURS_SRC = 'Argument names seen at call sites in the latest mined build. Mined by IzieStratt/sdmp (own miner).';
  const methods = [
    { name: 'a.b', status: 'undocumented', params_known: false, params_observed: { reason: { sites: 2, type: 'string' }, extra: { sites: 2, type: 'unknown' } }, params_observed_source: 'Seen in a locally installed client.' },
    { name: 'c.d', status: 'undocumented', params_known: false, params_observed: { old: { sites: 1, type: 'unknown' } }, params_observed_source: OURS_SRC },
  ];
  fs.writeFileSync(path.join(docs, 'methods.json'), JSON.stringify({ counts: {}, schema: { fields: {} }, methods }));
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ 'a.b': { first_build: '1', first_seen: '2026-01-01' }, 'c.d': { first_build: '1', first_seen: '2026-01-01' } }));
  fs.writeFileSync(path.join(dir, 'params.json'), JSON.stringify({ 'a.b': { build: 'b2', seen: '2026-12-17', params: { reason: { sites: 4, type: 'string' } } }, 'c.d': { build: 'b2', seen: '2026-12-17', params: { now: { sites: 1, type: 'unknown' } } } }));
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ buildNumber: 'b2', capturedDate: '2026-12-17' }));
  const run = () => execFileSync(process.execPath, ['src/sync-redocumented.mjs', path.join(dir, 'site'), '--state', path.join(dir, 'state.json'), '--params', path.join(dir, 'params.json'), '--meta', path.join(dir, 'meta.json'), '--summary', path.join(dir, 'sum.json')]);
  run();
  const read = () => Object.fromEntries(JSON.parse(fs.readFileSync(path.join(docs, 'methods.json'), 'utf8')).methods.map((m) => [m.name, m]));
  let m = read();
  assert.deepEqual(m['a.b'].params_observed, { reason: { sites: 4, type: 'string' }, extra: { sites: 2, type: 'unknown' } });
  assert.deepEqual(m['a.b'].params_observed_other, { extra: { sites: 2, type: 'unknown' } });
  assert.equal(m['a.b'].params_observed_other_source, 'Seen in a locally installed client.');
  assert.deepEqual(m['c.d'].params_observed, { now: { sites: 1, type: 'unknown' } }); // the miner's own old names still roll off
  assert.equal(m['c.d'].params_observed_other, undefined);
  const before = fs.readFileSync(path.join(docs, 'methods.json'), 'utf8');
  run();
  assert.equal(fs.readFileSync(path.join(docs, 'methods.json'), 'utf8'), before);
  // once the miner sees the name itself, it is no longer marked as the other pass's
  fs.writeFileSync(path.join(dir, 'params.json'), JSON.stringify({ 'a.b': { build: 'b3', seen: '2026-12-18', params: { reason: { sites: 4, type: 'string' }, extra: { sites: 1, type: 'unknown' } } } }));
  run(); m = read();
  assert.equal(m['a.b'].params_observed.extra.sites, 1);
  assert.equal(m['a.b'].params_observed_other, undefined);
  assert.equal(m['a.b'].params_observed_other_source, undefined);
});
