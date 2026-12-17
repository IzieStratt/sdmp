import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decodeCompact, emptyCanvas, finishCanvas, scanCanvas } from '../src/canvas.mjs';
import { renderMined } from '../src/redoc-mined.mjs';

// shapes copied from Slack's web client build 5fa0293407af (quip-collab-webapp, client-boot, client-boot-render), shortened
const quip = 'Ab12(e,t,n){"use strict";var i,iV,iY;iY="Sproto.handlers.RestoreDocumentVersionFromHash.Response",iV="Gproto.handlers.LoadDocumentVersion.Request109thread_id920bdocument_id9307version940bsecret_path9508sequence3",'
  + 'eg={0:{fullName_:"proto.section.Section"},1:{name_:"type",fieldType_:14,defaultValue_:0,printFn_:eT.TypeName},4:{name_:"parents",fieldType_:11,type_:eT.Parents},14:{name_:"edited_by_user_ids",repeated_:!0,fieldType_:9}},'
  + 'q="pproto.access.AccessUpdate102id920jthread_access_levele4";'
  + 'class s extends t_.a{static getDescriptor(){return t_.a.get$Descriptor(e.Request,iV)}static{this.ENUM=114}}'
  + 'fetch(buildCanvasTarget("/-/edit-document",t));let R="/-/load-data";T=`/-/call-handler/${(0,u.p)(t)}`}';
const socket = 'Cd34(e,t,n){"use strict";e((0,c.tN)({type:"presence_sub",ids:a}));e((0,g.tN)({channel_id:n,type:"temp_channel_sub"}));e((0,o.tN)({type:"tickle",reason:n}));(0,x.y)({type:"NOT_A_FRAME",id:1});'
  + 'let p="GS_REQUEST",f="subscription_update";sendMessage({teamId:e,message:{type:f,subtype:n,ids:a},label:n});'
  + 'DV:{USER_CHANGE_SUBSCRIBE:"user_change_subscribe_request"};this.send({type:"ping"}).then(()=>{})}';
const url = 'function getSocketUrl({teamId:e}){let m;return m=(0,eI.M6)(m,"token",s),m=(0,eI.M6)(m,"gateway_server",p.context),m}function getDefaultStartArgs(){let e={agent:(0,Nc.fj)()||"x"};return e}'
  + 'function getFlannelSpecificStartArgs(e){let t={agent_version:(0,t5.HF)(),cache_ts:0};return(0,tt.TZ)(e)||(t.no_presence=!0),t}';

test('compact descriptor decodes, and a malformed one yields nothing', () => {
  const d = decodeCompact('Gproto.handlers.LoadDocumentVersion.Request109thread_id920bdocument_id9307version940bsecret_path9508sequence3');
  assert.equal(d.name, 'proto.handlers.LoadDocumentVersion.Request');
  assert.deepEqual(d.fields.map((f) => `${f.num} ${f.name} ${f.type}`), ['1 thread_id string', '2 document_id string', '3 version string', '4 secret_path string', '5 sequence int64']);
  assert.deepEqual(decodeCompact('pproto.access.AccessUpdate102id920jthread_access_levele4').fields[1], { num: 2, name: 'thread_access_level', type: 'enum', label: '' });
  assert.equal(decodeCompact('Gproto.handlers.LoadDocumentVersion.Request109thread_id92'), null);
});

test('canvas: protos, handler ids and routes', () => {
  const r = finishCanvas(scanCanvas(quip, emptyCanvas()));
  assert.ok(r['canvas-protos'].includes('proto.handlers.LoadDocumentVersion.Request: 5 sequence int64'));
  assert.ok(r['canvas-protos'].includes('proto.handlers.RestoreDocumentVersionFromHash.Response:'));
  assert.ok(r['canvas-protos'].includes('proto.section.Section: 14 edited_by_user_ids string repeated'));
  assert.deepEqual(r['canvas-handlers'], ['LoadDocumentVersion=114']);
  assert.deepEqual(r['canvas-routes'], ['/-/call-handler/{}', '/-/edit-document', '/-/load-data']);
});

test('realtime: outgoing frames through the send thunk only, subtypes, ping and the socket URL', () => {
  const acc = emptyCanvas();
  scanCanvas(socket, acc); scanCanvas(url, acc);
  const r = finishCanvas(acc);
  assert.deepEqual(r['rtm-outgoing'], ['ping', 'presence_sub: ids', 'subscription_update/user_change_subscribe_request', 'subscription_update: ids, subtype', 'temp_channel_sub: channel_id', 'tickle: reason']);
  assert.deepEqual(r['gateway-url'], ['start_args: agent', 'start_args: agent_version', 'start_args: cache_ts', 'start_args: no_presence', 'url: gateway_server', 'url: token']);
});

test('ReDocumented page: handler table with its request fields, stable output', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdmp-redoc-'));
  const acc = emptyCanvas();
  for (const js of [quip, socket, url]) scanCanvas(js, acc);
  for (const [cat, lines] of Object.entries(finishCanvas(acc))) fs.writeFileSync(path.join(dir, `${cat}.txt`), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'api-methods.txt'), 'quip.thread.synchronize\nworkflows.taskRuns.start\nchat.postMessage\n');
  fs.writeFileSync(path.join(dir, 'api-args.txt'), 'workflows.taskRuns.start: workflow_id\n');
  fs.writeFileSync(path.join(dir, 'api-errors.txt'), 'workflows.taskRuns.start: task_paused, task_run_cooldown\n');
  fs.writeFileSync(path.join(dir, 'experiments.json'), JSON.stringify({ wfb_agent_tasks_tab: ['on'], other: [] }));
  fs.writeFileSync(path.join(dir, 'components.txt'), 'AgentTaskItem\nComposer\n');
  const meta = { buildNumber: 'b1', capturedDate: '2026-12-17' };
  const doc = renderMined(dir, meta);
  assert.match(doc, /\| 114 \| `LoadDocumentVersion` \| `1 thread_id string`<br>`2 document_id string`/);
  assert.match(doc, /\| `workflows\.taskRuns\.start` \| `workflow_id` \| `task_paused`, `task_run_cooldown` \|/);
  assert.match(doc, /\| `quip\.thread\.synchronize` \|/);
  assert.match(doc, /- `wfb_agent_tasks_tab` \(groups: `on`\)/);
  assert.ok(doc.includes('`AgentTaskItem`') && !doc.includes('Composer') && !doc.includes('chat.postMessage'));
  assert.equal(renderMined(dir, meta), doc);
});
