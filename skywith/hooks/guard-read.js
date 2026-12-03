#!/usr/bin/env node
// PreToolUse(Read·Grep) 훅: 비밀 파일(.env, auth.json, 키 파일)의 내용을 대화에 들이기 전에 사용자에게 묻는다.
//   - Read: file_path가 비밀 파일이면
//   - Grep: path가 비밀 파일이거나, glob이 비밀 파일을 겨냥하면(.env*, *.pem, auth.json 등)
// .env.example 같은 견본은 묻지 않는다. 폴더 전체를 훑는 Grep(glob 없음)은 판단하지 않는다.
const { isSecretPath, ask } = require("./guard-bash.js");

const HINT = "값이 대화에 들어간다. 키 이름만 필요하면 .env.example을 본다.";
const base = (p) => String(p).split(/[\\/]/).pop();

// glob을 실제로 매칭해 볼 대표 비밀 파일 이름(isSecretPath가 비밀로 보는 이름들)
const SECRET_SAMPLES = [
  ".env", ".env.local", ".env.production", ".env.development", ".env.test", ".env.staging",
  "auth.json", "credentials.json", ".credentials.json", ".netrc", "id_rsa", "id_ed25519", "id_ecdsa", "server.pem", "key.pem",
];

/** {a,b} 중괄호를 펼친다(중첩 포함). 너무 많이 펼쳐지면 거기서 멈춘다. */
function expandBraces(glob, limit = 256) {
  const out = [];
  const stack = [glob];
  while (stack.length && out.length < limit) {
    const g = stack.pop();
    const open = g.indexOf("{");
    let depth = 0;
    let close = -1;
    const commas = [];
    for (let i = open; open >= 0 && i < g.length; i++) {
      if (g[i] === "{") depth++;
      else if (g[i] === "}" && --depth === 0) {
        close = i;
        break;
      } else if (g[i] === "," && depth === 1) commas.push(i);
    }
    if (open < 0 || close < 0) {
      out.push(g);
      continue;
    }
    const bounds = [open, ...commas, close];
    for (let k = 0; k < bounds.length - 1; k++) stack.push(g.slice(0, open) + g.slice(bounds[k] + 1, bounds[k + 1]) + g.slice(close + 1));
  }
  return out;
}

/** 파일 이름 한 칸짜리 glob을 정규식으로(*, ?, [..] 지원). 점으로 시작하는 이름에도 *가 맞는 것으로 본다. */
function nameRegex(pattern) {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "*") re += ".*";
    else if (ch === "?") re += ".";
    else if (ch === "[") {
      const end = pattern.indexOf("]", i + 1);
      if (end < 0) re += "\\[";
      else {
        re += `[${pattern.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else re += ch.replace(/[.+^$()|\\/]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}

/** glob 패턴이 비밀 파일을 겨냥하면 맞는 이름 하나를, 아니면 null을 돌려준다. */
function secretGlob(glob) {
  for (const raw of String(glob).split(/\s+/).filter(Boolean)) {
    if (raw.startsWith("!")) continue; // 제외 패턴
    for (const g of expandBraces(raw)) {
      const name = base(g);
      if (!name || /^\*+$/.test(name)) continue; // 폴더 전체(*, **)는 판단하지 않는다
      let re;
      try {
        re = nameRegex(name);
      } catch {
        continue;
      }
      const hit = SECRET_SAMPLES.find((s) => re.test(s));
      if (hit) return hit;
    }
  }
  return null;
}

/** 훅 입력 하나에 대한 ask 사유. 해당 없으면 null. */
function decide(input) {
  if (!input || typeof input !== "object" || !input.tool_input || typeof input.tool_input !== "object") return null;
  const t = input.tool_input;
  if (input.tool_name === "Read") {
    if (typeof t.file_path === "string" && isSecretPath(t.file_path)) return `비밀 파일(${base(t.file_path)})을 읽는다. ${HINT}`;
    return null;
  }
  if (input.tool_name === "Grep") {
    if (typeof t.path === "string" && isSecretPath(t.path)) return `비밀 파일(${base(t.path)}) 안을 검색한다. ${HINT}`;
    const g = typeof t.glob === "string" ? secretGlob(t.glob) : null;
    if (g) return `비밀 파일(${g} 등)에 맞는 패턴(${t.glob})으로 검색한다. ${HINT}`;
  }
  return null;
}

function main() {
  let input;
  try {
    input = JSON.parse(require("fs").readFileSync(0, "utf8"));
  } catch {
    process.exit(0);
  }
  const reason = decide(input);
  if (reason) ask(reason);
}

if (require.main === module) main();
module.exports = { secretGlob, decide };
