#!/usr/bin/env node
// 관제실(agent-ops) 기록 훅. 세션 상태를 로컬 큐에 한 줄 쓰고, 설정이 있으면 서버로 보낸다.
//   node ops-emit.js <kind>   kind: session_start | user_prompt | notification | stop | stop_failure
//                                   | session_end | tool | task_created | task_completed
// 설정: ~/.config/agent-ops/config.json {"url": "http://desktop:8787", "token": "..."}
//       없으면 큐에만 쌓고 보내지 않는다(설정한 뒤 다음 훅 때 한꺼번에 보낸다).
// 보내지 않는 것: 프롬프트·대화 원문·도구 입력. 단계 이름과 알림 메시지(120자)만 보낸다.
// 어떤 실패에도 exit 0. 관제 때문에 세션이 느려지거나 멈추면 안 된다.
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ACTIVITY_EVERY_MS = 30 * 1000;
const QUEUE_MAX_LINES = 5000;
const SEND_TIMEOUT_MS = 1500;
const STATE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PLAN_TOOL = /^mcp__ccd_turn__update_plan$/;
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|AKIA[0-9A-Z]{12,}|xox[abpr]-[A-Za-z0-9-]{8,})/g;

const home = () => process.env.AGENT_OPS_HOME || path.join(os.homedir(), ".claude", "agent-ops");
const configPath = () =>
  process.env.AGENT_OPS_CONFIG || path.join(os.homedir(), ".config", "agent-ops", "config.json");

const clip = (s, n) => (typeof s === "string" ? s.replace(SECRET, "[가림]").slice(0, n) : undefined);
const safeId = (s) => String(s || "").replace(/[^\w.-]/g, "_").slice(0, 100);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

/** 앱 계획 도구(update_plan) 호출을 세션별 단계 목록에 반영한다. 전체 목록이나 advance/done/start 변화량이 온다. */
function applyPlan(items, input) {
  let list = Array.isArray(items) ? items.map((i) => ({ ...i })) : [];
  if (Array.isArray(input.items)) {
    list = input.items
      .filter((i) => i && typeof i.content === "string")
      .map((i) => ({ content: i.content, status: i.status }));
  }
  const at = (n) => list[n - 1];
  if (Array.isArray(input.done)) for (const n of input.done) if (at(n)) at(n).status = "completed";
  if (input.advance) {
    const cur = list.findIndex((i) => i.status === "in_progress");
    if (cur >= 0) list[cur].status = "completed";
    const next = list.findIndex((i, k) => k > cur && i.status === "pending");
    if (next >= 0) list[next].status = "in_progress";
  }
  if (Number.isInteger(input.start) && at(input.start)) {
    for (const i of list) if (i.status === "in_progress") i.status = "pending";
    at(input.start).status = "in_progress";
  }
  return list;
}

function planData(list) {
  const current = list.find((i) => i.status === "in_progress");
  return {
    done: list.filter((i) => i.status === "completed").length,
    total: list.length,
    current: current ? clip(current.content, 60) : undefined,
  };
}

/** 훅 입력 하나를 보낼 이벤트 목록으로 바꾼다. state는 세션별 로컬 상태(직접 고친다). */
function buildEvents(kind, input, state, now) {
  const base = { session: safeId(input.session_id), project: path.basename(input.cwd || "") };
  const out = [];
  const push = (event, data = {}) => {
    out.push({ id: crypto.randomUUID().replace(/-/g, ""), ...base, event, at: now, data });
    state.last = event;
  };

  if (kind === "session_start") push("session_start", { source: clip(input.source, 20) });
  else if (kind === "user_prompt") push("user_prompt");
  else if (kind === "notification")
    push("notification", { type: clip(input.notification_type, 40), message: clip(input.message, 120) });
  else if (kind === "stop") push("stop");
  else if (kind === "stop_failure") push("stop_failure", { error: clip(input.error, 40) });
  else if (kind === "session_end") push("session_end", { reason: clip(input.reason, 40) });
  else if (kind === "task_created" || kind === "task_completed") {
    const tasks = (state.tasks = state.tasks || {});
    const id = safeId(input.task_id || input.task_subject);
    if (!id) return out;
    tasks[id] = kind === "task_completed" ? "completed" : tasks[id] || "pending";
    const all = Object.values(tasks);
    push("plan", { done: all.filter((s) => s === "completed").length, total: all.length });
  } else if (kind === "tool") {
    const waitingOrIdle = state.last === "notification" || state.last === "stop";
    if (waitingOrIdle || state.activityAt === undefined || now - state.activityAt >= ACTIVITY_EVERY_MS) {
      push("activity");
      state.activityAt = now;
    }
    if (PLAN_TOOL.test(input.tool_name || "") && input.tool_input && typeof input.tool_input === "object") {
      state.plan = applyPlan(state.plan, input.tool_input);
      push("plan", planData(state.plan));
    }
  }
  return out;
}

function appendQueue(dir, events) {
  if (!events.length) return;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "queue.jsonl");
  fs.appendFileSync(file, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  try {
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    if (lines.length > QUEUE_MAX_LINES) {
      // 오래 오프라인이면 오래된 것부터 버린다
      fs.writeFileSync(file, lines.slice(-QUEUE_MAX_LINES).join("\n") + "\n");
    }
  } catch {
    // 크기 정리는 다음 번에
  }
}

/** 큐를 통째로 떼어 내(rename은 한 프로세스만 성공) 서버로 보내고, 실패하면 큐에 되돌린다. */
async function flush(dir, config, fetchImpl = globalThis.fetch) {
  if (!config || typeof config.url !== "string" || typeof config.token !== "string") return "no-config";
  if (typeof fetchImpl !== "function") return "no-fetch";
  const queue = path.join(dir, "queue.jsonl");
  const sending = path.join(dir, `sending-${process.pid}-${Date.now()}.jsonl`);
  // 이전에 보내다 죽은 파일도 함께 보낸다
  const leftovers = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith("sending-"))
    .map((f) => path.join(dir, f))
    .filter((f) => Date.now() - fs.statSync(f).mtimeMs > 30 * 1000);
  try {
    fs.renameSync(queue, sending);
  } catch {
    if (!leftovers.length) return "empty";
    fs.writeFileSync(sending, "");
  }
  const files = [sending, ...leftovers];
  const lines = files.flatMap((f) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean));
  const events = lines.flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
  try {
    for (let i = 0; i < events.length; i += 1000) {
      const res = await fetchImpl(`${config.url.replace(/\/$/, "")}/api/events`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${config.token}` },
        body: JSON.stringify(events.slice(i, i + 1000)),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (res.status === 401) throw new Error("token");
      if (!res.ok) throw new Error(`http ${res.status}`);
    }
    for (const f of files) fs.rmSync(f, { force: true });
    return "sent";
  } catch {
    // 서버가 같은 id를 무시하므로, 일부가 이미 들어갔어도 통째로 되돌려도 안전하다
    if (lines.length) fs.appendFileSync(queue, lines.join("\n") + "\n");
    for (const f of files) fs.rmSync(f, { force: true });
    return "kept";
  }
}

function cleanupStates(dir, now) {
  for (const f of fs.readdirSync(dir)) {
    if (!f.startsWith("state-")) continue;
    const file = path.join(dir, f);
    if (now - fs.statSync(file).mtimeMs > STATE_TTL_MS) fs.rmSync(file, { force: true });
  }
}

async function main() {
  const kind = process.argv[2];
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  const input = JSON.parse(raw || "{}");
  if (!input.session_id) return;

  const dir = home();
  const now = Date.now();
  const stateFile = path.join(dir, `state-${safeId(input.session_id)}.json`);
  const state = readJson(stateFile, {});
  const events = buildEvents(kind, input, state, now);
  if (kind === "session_end") fs.rmSync(stateFile, { force: true });
  else if (events.length) writeJson(stateFile, state);
  appendQueue(dir, events);
  if (kind === "session_start") cleanupStates(dir, now);
  await flush(dir, readJson(configPath(), null));
}

if (require.main === module) {
  main()
    .catch(() => {})
    .finally(() => process.exit(0));
}

module.exports = { applyPlan, planData, buildEvents, appendQueue, flush };
