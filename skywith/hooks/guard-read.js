#!/usr/bin/env node
// PreToolUse(Read·Grep) 훅: 비밀 파일(.env, auth.json, 키 파일)의 내용을 대화에 들이기 전에 사용자에게 묻는다.
//   - Read: file_path가 비밀 파일이면
//   - Grep: path가 비밀 파일이거나, glob이 비밀 파일을 겨냥하면(.env*, *.pem, auth.json 등)
// .env.example 같은 견본은 묻지 않는다. 폴더 전체를 훑는 Grep(glob 없음)은 판단하지 않는다.
const { isSecretPath, ask } = require("./guard-bash.js");

const HINT = "값이 대화에 들어간다. 키 이름만 필요하면 .env.example을 본다.";
const base = (p) => String(p).split(/[\\/]/).pop();

/** glob 패턴이 비밀 파일을 겨냥하면 그 조각을, 아니면 null을 돌려준다. */
function secretGlob(glob) {
  for (const part of String(glob).split(/[,{}\s]+/).filter(Boolean)) {
    if (part.startsWith("!")) continue; // 제외 패턴
    const name = base(part);
    if (/\.(example|sample|template|dist)\**$/i.test(name)) continue; // 견본만 고르는 패턴
    if (isSecretPath(name)) return name;
    // .env* / .env.* / *.env 처럼 .env를 포함하는 패턴(견본 이름만 고른 패턴은 제외)
    if (/^(\*|\.env)[^/]*$/.test(name) && /(^|\*)\.env(\*|\.\*|$)/.test(name)) return name;
    // *.pem 처럼 키 확장자를 고르는 패턴
    if (/^\*+\.pem$/.test(name)) return name;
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
    if (g) return `비밀 파일을 겨냥한 패턴(${g})으로 검색한다. ${HINT}`;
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
