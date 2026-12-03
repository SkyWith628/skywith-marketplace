#!/usr/bin/env node
// 완료 전 검증 훅. 프로젝트에 .claude/verify.json이 있을 때만 동작한다(없으면 아무것도 안 함).
//   SessionStart:  node verify-stop.js baseline      → 세션 시작 시점의 작업 트리 상태를 기억한다.
//   SessionStart:  node verify-stop.js baseline-run  → (async) 시작 시점에도 검증을 한 번 돌려 결과를 기억한다.
//   Stop:          node verify-stop.js               → 그 뒤로 코드가 바뀌었으면 검증 명령을 돌리고, 실패하면 종료를 막는다.
// 같은 작업 트리 상태는 한 번만 검사한다. 그래서 실패를 한 번 알린 뒤 아무것도 안 바꾸고 끝내면 통과한다(무한 루프 없음).
// 시작 때부터 같은 출력으로 실패하던 검사는 "이번 변경 때문이 아님"을 붙여 세션당 한 번만 막는다.
// 출력이 달라졌으면(새 실패가 섞였을 수 있음) 평소처럼 막는다.
//
// verify.json: {"commands": ["npm run typecheck", "npm test"], "timeoutSec": 180}
const { execFileSync, spawn, spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TAIL = 3000;

/** start에서 위로 올라가며 .claude/verify.json이 있는 폴더를 찾는다. */
function findRoot(start) {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, ".claude", "verify.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function loadConfig(root) {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, ".claude", "verify.json"), "utf8"));
    const commands = Array.isArray(cfg.commands) ? cfg.commands.filter((c) => typeof c === "string" && c.trim()) : [];
    const timeoutSec = Number.isFinite(cfg.timeoutSec) && cfg.timeoutSec > 0 ? cfg.timeoutSec : 180;
    return commands.length ? { commands, timeoutSec } : null;
  } catch {
    return null;
  }
}

/** 작업 트리 상태 지문(HEAD + 변경 내용 + 미추적 파일). git 레포가 아니면 null. */
function fingerprint(root) {
  const git = (...args) =>
    execFileSync("git", ["-c", "core.quotepath=false", ...args], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  try {
    const hash = crypto.createHash("sha256");
    let head = "";
    try {
      head = git("rev-parse", "HEAD");
    } catch {
      // 커밋이 아직 없는 레포
    }
    hash.update(head);
    hash.update(git("status", "--porcelain=v1", "-uall"));
    if (head) hash.update(git("diff", "HEAD"));
    for (const file of git("ls-files", "--others", "--exclude-standard").split("\n").filter(Boolean)) {
      try {
        const st = fs.statSync(path.join(root, file));
        hash.update(`${file}:${st.size}:${st.mtimeMs}`);
      } catch {
        // 사라진 파일은 건너뛴다
      }
    }
    return hash.digest("hex");
  } catch {
    return null;
  }
}

function statePath(sessionId, root) {
  const base = process.env.CLAUDE_PLUGIN_DATA || path.join(os.tmpdir(), "skywith");
  const key = crypto.createHash("sha256").update(`${sessionId}\n${root}`).digest("hex").slice(0, 24);
  return path.join(base, "verify", `${key}.json`);
}

function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // 임시 파일에 쓴 뒤 바꿔 끼워, 쓰는 도중에 읽어도 반쪽 JSON이 보이지 않게 한다
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, file);
  } catch {
    // 상태를 못 써도 세션은 막지 않는다
  }
}

/**
 * 명령을 모두 차례로 돌린다(실패해도 다음 명령을 돈다. 앞 명령의 기존 실패가 뒤 명령의 새 실패를 가리지 않게).
 * @returns {{ok: boolean, failures: {command: string, code: string|number, output: string, sig: string|null}[]}}
 *   sig는 시간 초과면 null(시간 초과는 "같은 실패"로 보지 않는다).
 */
async function runCommands(root, config) {
  const deadline = Date.now() + config.timeoutSec * 1000;
  const failures = [];
  for (const command of config.commands) {
    const left = deadline - Date.now();
    if (left <= 0) {
      failures.push({ command, code: "timeout", output: "", sig: null });
      continue;
    }
    const res = await runOne(command, root, left);
    if (res.timedOut) failures.push({ command, code: "timeout", output: tail(res.output), sig: null });
    else if (res.code !== 0) failures.push({ command, code: res.code, output: tail(res.output), sig: failureSig({ command, code: res.code, output: res.output }) });
  }
  return { ok: failures.length === 0, failures };
}

const OUTPUT_MAX = 64 * 1024 * 1024;

/**
 * 셸 명령 하나를 돌린다. 시간이 지나면 프로세스 트리째 끝낸다
 * (spawnSync의 timeout은 셸만 죽여서 Windows에서 손자 프로세스가 남는다).
 */
function runOne(command, root, ms) {
  return new Promise((resolve) => {
    const win = process.platform === "win32";
    let child;
    try {
      child = spawn(command, { cwd: root, shell: true, windowsHide: true, detached: !win });
    } catch (err) {
      resolve({ code: String(err.code || "spawn"), timedOut: false, output: err.message });
      return;
    }
    let out = "";
    const add = (d) => {
      if (out.length < OUTPUT_MAX) out += d;
    };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid, win);
    }, ms);
    const done = (code, signal) => {
      clearTimeout(timer);
      resolve({ code: code ?? String(signal || "error"), timedOut, output: out.trim() });
    };
    child.on("error", (err) => {
      add(`\n${err.message}`);
      done(String(err.code || "error"));
    });
    child.on("close", done);
  });
}

function killTree(pid, win) {
  try {
    if (win) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else process.kill(-pid, "SIGKILL"); // detached로 띄워 프로세스 그룹째 끝낸다
  } catch {
    // 이미 끝났으면 무시
  }
}

function tail(text) {
  return text.length > TAIL ? `…\n${text.slice(-TAIL)}` : text;
}

/** 실패 출력(잘리기 전 전체)의 지문. 실행 시간·시각처럼 매번 바뀌는 값은 지운다. */
function failureSig(result) {
  const text = String(result.output || "")
    .replace(/\d{4}-\d\d-\d\d[T ][\d:.]+Z?/g, "#")
    .replace(/duration_ms\s+[\d.]+/g, "duration_ms #")
    .replace(/\d+(\.\d+)?\s?(ms|s)\b/g, "#");
  return crypto.createHash("sha256").update(`${result.command}\n${result.code}\n${text}`).digest("hex").slice(0, 24);
}

const RUNNING_STALE_MS = 15 * 60 * 1000;

/** 상태 파일을 다시 읽어 바꾼 뒤 쓴다(동시에 도는 baseline-run과 덮어쓰기를 줄인다). */
function updateState(file, change) {
  const next = { ...(readState(file) || {}) };
  change(next);
  writeState(file, next);
}

/**
 * @returns {Promise<null | {block: string}>} null이면 종료를 허용한다.
 */
async function check(mode, input, run = runCommands) {
  const root = findRoot(input.cwd || process.cwd());
  if (!root) return null;
  const config = loadConfig(root);
  if (!config) return null;
  const fp = fingerprint(root);
  if (!fp) return null;
  const hasSession = !!input.session_id; // 세션 id가 없으면 기존 실패 구분을 쓰지 않는다(세션 사이 공유 방지)
  const file = statePath(String(input.session_id || "nosession"), root);
  const state = readState(file);

  if (mode === "baseline") {
    if (!state) writeState(file, { checked: fp, start: fp });
    return null;
  }
  if (mode === "baseline-run") {
    if (!hasSession) return null;
    // SessionStart 훅은 동시에 돌 수 있으니 baseline보다 먼저 와도 시작 상태를 직접 기록한다.
    if (!state) writeState(file, { checked: fp, start: fp });
    else if (state.start !== fp || state.baseline) return null; // 이미 바뀌었거나 기록됨
    else if (state.baselineRunning && Date.now() - state.baselineRunning < RUNNING_STALE_MS) return null; // resume 등으로 이미 도는 중
    updateState(file, (s) => {
      s.baselineRunning = Date.now();
    });
    const result = await run(root, config);
    const unchanged = fingerprint(root) === fp; // 도는 동안 바뀌었으면 기준으로 쓰지 않는다
    updateState(file, (s) => {
      delete s.baselineRunning;
      const known = result.failures.filter((f) => f.sig); // 시간 초과는 기준에 넣지 않는다
      if (unchanged) s.baseline = { sigs: known.map((f) => f.sig), commands: known.map((f) => f.command) };
    });
    return null;
  }
  if (state && state.checked === fp) return null; // 세션 시작 때와 같거나 이미 검사한 상태
  const result = await run(root, config);
  const base = hasSession ? (readState(file) || {}).baseline : null;
  const baseSigs = new Set(base && Array.isArray(base.sigs) ? base.sigs : []);
  const baseCommands = new Set(base && Array.isArray(base.commands) ? base.commands : []);
  const fresh = result.failures.filter((f) => !(f.sig && baseSigs.has(f.sig))); // 시작 때 없던 실패(시간 초과 포함)
  const old = result.failures.filter((f) => f.sig && baseSigs.has(f.sig));
  const key = old.map((f) => f.sig).sort().join(",");
  let reported = false;
  updateState(file, (s) => {
    s.checked = fp;
    s.ok = result.ok;
    if (!result.ok && fresh.length === 0) {
      s.reported = Array.isArray(s.reported) ? s.reported : [];
      reported = s.reported.includes(key);
      if (!reported) s.reported.push(key);
    }
  });
  if (result.ok || reported) return null;

  const show = (f) => `\`${f.command}\` → ${f.code}\n${f.output}`;
  let body;
  if (fresh.length) {
    body = fresh.map(show).join("\n\n");
    const changed = fresh.filter((f) => f.sig && baseCommands.has(f.command)).map((f) => `\`${f.command}\``);
    if (changed.length) body += `\n\n${changed.join(", ")}은(는) 세션 시작 때도 실패했지만 출력이 달라졌다. 이번 변경으로 새 실패가 섞였을 수 있으니 차이를 확인한다.`;
    if (old.length) body += `\n\n(그 밖에 ${old.map((f) => `\`${f.command}\``).join(", ")}은(는) 세션 시작 때와 같은 출력으로 실패한다 — 이번 변경 때문이 아니다.)`;
  } else {
    body =
      old.map(show).join("\n\n") +
      "\n\n이 실패는 모두 세션 시작 때도 같은 출력으로 나던 것이다 — 이번 변경 때문이 아니다. " +
      "이번 요청 범위가 아니면 고치지 말고 사용자에게 그대로 보고하고 끝낸다. 같은 실패로는 이 세션에서 다시 막지 않는다.";
  }
  return {
    block:
      `완료 전 검증 실패 (.claude/verify.json): ${body}\n\n` +
      "원인을 고친 뒤 끝낸다. 지금 고칠 수 없으면 실패한 명령과 출력을 사용자에게 그대로 보고하고 끝낸다. " +
      "작업 트리가 바뀌지 않으면 이 검사는 다시 막지 않는다.",
  };
}

async function main() {
  let input = {};
  try {
    input = JSON.parse(fs.readFileSync(0, "utf8")) || {};
  } catch {
    // 입력이 없으면 현재 폴더 기준으로 본다
  }
  let outcome = null;
  try {
    const mode = ["baseline", "baseline-run"].includes(process.argv[2]) ? process.argv[2] : "stop";
    outcome = await check(mode, input);
  } catch (err) {
    process.stderr.write(`skywith verify: ${err.message}\n`);
  }
  if (outcome) {
    // Stop 훅은 exit 2 + stderr로 종료를 막는다(공식 문서에서 확인된 방식).
    process.stderr.write(outcome.block);
    process.exitCode = 2;
  }
}

if (require.main === module) main();
module.exports = { findRoot, loadConfig, fingerprint, failureSig, check };
