// 관제실 기록 훅(ops-emit) 테스트. 실행: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', 'skywith', 'hooks', 'ops-emit.js');
const require = createRequire(import.meta.url);
const ops = require(script);

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ops-emit-'));
const input = (extra = {}) => ({ session_id: 's1', cwd: '/Users/me/dev/env-check', ...extra });

test('ops: 프롬프트·도구 입력은 보내지 않고 허용한 값만 담는다', () => {
  const state = {};
  const [e] = ops.buildEvents('user_prompt', input({ prompt: '비밀 대화' }), state, 1000);
  assert.equal(e.event, 'user_prompt');
  assert.equal(e.project, 'env-check');
  assert.deepEqual(e.data, {});
  assert.ok(!JSON.stringify(e).includes('비밀'));

  const [n] = ops.buildEvents(
    'notification',
    input({ notification_type: 'permission_prompt', message: 'token sk-abcdefghijklmn ' + 'x'.repeat(300) }),
    state,
    1000,
  );
  assert.equal(n.data.type, 'permission_prompt');
  assert.ok(n.data.message.length <= 120 && n.data.message.includes('[가림]'));
});

test('ops: 도구 활동은 30초에 한 번, 대기 직후엔 바로 보낸다', () => {
  const state = {};
  assert.equal(ops.buildEvents('tool', input({ tool_name: 'Read' }), state, 0).length, 1);
  assert.equal(ops.buildEvents('tool', input({ tool_name: 'Read' }), state, 10_000).length, 0);
  ops.buildEvents('notification', input({ notification_type: 'permission_prompt' }), state, 11_000);
  assert.equal(ops.buildEvents('tool', input({ tool_name: 'Bash' }), state, 12_000).length, 1);
  assert.equal(ops.buildEvents('tool', input({ tool_name: 'Read' }), state, 45_000).length, 1);
});

test('ops: 계획 도구의 전체 목록과 advance·done·start를 따라간다', () => {
  let list = ops.applyPlan([], {
    items: [
      { content: 'a', status: 'in_progress' },
      { content: 'b', status: 'pending' },
      { content: 'c', status: 'pending' },
    ],
  });
  assert.deepEqual(ops.planData(list), { done: 0, total: 3, current: 'a' });
  list = ops.applyPlan(list, { advance: true });
  assert.deepEqual(ops.planData(list), { done: 1, total: 3, current: 'b' });
  list = ops.applyPlan(list, { done: [2], start: 3 });
  assert.deepEqual(ops.planData(list), { done: 2, total: 3, current: 'c' });
  list = ops.applyPlan(list, { advance: true });
  assert.deepEqual(ops.planData(list), { done: 3, total: 3, current: undefined });

  const state = {};
  const evs = ops.buildEvents(
    'tool',
    input({ tool_name: 'mcp__ccd_turn__update_plan', tool_input: { items: [{ content: 'x', status: 'in_progress' }] } }),
    state,
    0,
  );
  assert.deepEqual(evs.map((e) => e.event), ['activity', 'plan']);
});

test('ops: TaskCreated·TaskCompleted로 작업률을 센다', () => {
  const state = {};
  ops.buildEvents('task_created', input({ task_id: '1', task_subject: 'a' }), state, 0);
  ops.buildEvents('task_created', input({ task_id: '2', task_subject: 'b' }), state, 0);
  const [e] = ops.buildEvents('task_completed', input({ task_id: '1' }), state, 0);
  assert.deepEqual(e.data, { done: 1, total: 2 });
});

test('ops: 서버가 꺼져 있으면 큐에 남기고, 살아나면 보낸 뒤 비운다', async () => {
  const dir = tmp();
  const evs = ops.buildEvents('stop', input(), {}, 0);
  ops.appendQueue(dir, evs);
  const cfg = { url: 'http://x', token: 't' };
  const down = async () => {
    throw new Error('ECONNREFUSED');
  };
  assert.equal(await ops.flush(dir, cfg, down), 'kept');
  assert.equal(fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').trim().split('\n').length, 1);

  const sent = [];
  const up = async (_url, opts) => {
    sent.push(...JSON.parse(opts.body));
    return { ok: true, status: 200 };
  };
  assert.equal(await ops.flush(dir, cfg, up), 'sent');
  assert.equal(sent.length, 1);
  assert.ok(!fs.existsSync(path.join(dir, 'queue.jsonl')));
  assert.equal(await ops.flush(dir, null, up), 'no-config');
});

test('ops: 설정이 없어도 exit 0으로 빨리 끝나고 큐에 쌓는다', () => {
  const dir = tmp();
  const t0 = Date.now();
  const r = spawnSync('node', [script, 'stop'], {
    input: JSON.stringify(input()),
    env: { ...process.env, AGENT_OPS_HOME: dir, AGENT_OPS_CONFIG: path.join(dir, 'none.json') },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0);
  assert.ok(Date.now() - t0 < 2000);
  assert.ok(fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').includes('"stop"'));

  const bad = spawnSync('node', [script, 'stop'], { input: 'not json', env: { ...process.env, AGENT_OPS_HOME: dir } });
  assert.equal(bad.status, 0);
});
