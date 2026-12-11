#!/usr/bin/env node
// PreToolUse(Bash) 훅: 전역 규칙 중 "말로만 두면 안 지켜지는 것"을 실행 전에 사용자 확인으로 돌린다.
//   - git push --force / -f / --force-with-lease / +refspec
//   - git reset --hard (단, 커밋 안 한 변경도 대상에 없는 커밋도 없어 잃을 게 없으면 통과)
//   - PUBLIC이거나 공개 여부를 확인하지 못한 레포로 가는 git push
//   - 클라우드 동기화 폴더(OneDrive·iCloud 등) 안에서의 git 쓰기 명령, 패키지 설치, 가상환경 생성
//   - 비밀 파일(.env, auth.json, 키 파일) 내용을 출력하는 명령
// 막지 않고 "ask"로 묻는다(전역 규칙: 확인받은 뒤에 한다). 해당 없으면 아무 결정도 내지 않는다.
const { execFileSync } = require("child_process");
const path = require("path");

const OPERATORS = new Set([";", "&&", "||", "|", "&", "(", ")", "\n"]);

/**
 * 셸 명령을 따옴표를 존중해 세그먼트(토큰 배열)들로 나눈다. 완전한 셸 파서는 아니다.
 * shell이 "powershell"이면 \는 경로 구분자 그대로 두고 백틱(`)을 이스케이프로 본다.
 */
function splitSegments(command, shell = "bash") {
  const pwsh = shell === "powershell";
  const esc = pwsh ? "`" : "\\";
  const segments = [];
  let tokens = [];
  let cur = "";
  let has = false;
  let quote = null;
  const pushToken = () => {
    if (has) tokens.push(cur);
    cur = "";
    has = false;
  };
  const pushSegment = () => {
    pushToken();
    if (pwsh) tokens = dropAssignment(tokens);
    if (tokens.length) segments.push(tokens);
    tokens = [];
  };
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else cur += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') quote = null;
      else if (ch === esc && i + 1 < command.length) cur += command[++i];
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      has = true;
    } else if (ch === esc && i + 1 < command.length) {
      if (command[i + 1] === "\n") i++; // 줄 이음
      else if (command[i + 1] === "\r" && command[i + 2] === "\n") i += 2; // CRLF 줄 이음
      else {
        cur += command[++i];
        has = true;
      }
    } else if (ch === " " || ch === "\t" || ch === "\r") {
      pushToken();
    } else if (OPERATORS.has(command.slice(i, i + 2))) {
      pushSegment();
      i++;
    } else if (OPERATORS.has(ch) || (pwsh && (ch === "{" || ch === "}"))) {
      pushSegment(); // PowerShell 스크립트 블록 { } 안도 따로 본다
    } else {
      cur += ch;
      has = true;
    }
  }
  pushSegment();
  return segments;
}

/** PowerShell 세그먼트 앞의 변수 대입(`$x = `, `$x=`, `$x +=`)을 떼어 낸다. */
function dropAssignment(tokens) {
  let t = tokens;
  for (;;) {
    if (t.length >= 2 && /^\$[\w:]+$/.test(t[0]) && /^[-+*/]?=$/.test(t[1])) t = t.slice(2);
    else if (t.length >= 1 && /^\$[\w:]+[-+*/]?=$/.test(t[0])) t = t.slice(1);
    else {
      const m = t.length >= 1 && /^\$[\w:]+[-+*/]?=(.+)$/.exec(t[0]);
      if (!m) return t;
      t = [m[1], ...t.slice(1)];
    }
  }
}

const WRAPPERS = new Set(["sudo", "command", "env", "time", "nohup"]);

/** 세그먼트에서 환경변수 대입·래퍼를 건너뛰고 {bin, args}를 돌려준다. */
function head(tokens) {
  let i = 0;
  while (i < tokens.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i]) || WRAPPERS.has(tokens[i]))) i++;
  if (i >= tokens.length) return null;
  const bin = tokens[i]
    .split(/[\\/]/)
    .pop()
    .toLowerCase()
    .replace(/\.exe$/, "");
  return { bin, args: tokens.slice(i + 1) };
}

/** 세그먼트가 git 호출이면 {dir, sub, args}를, 아니면 null을 돌려준다. */
function parseGit(tokens) {
  const cmd = head(tokens);
  if (!cmd || cmd.bin !== "git") return null;
  const rest = cmd.args;
  let i = 0;
  let dir = null;
  while (i < rest.length && rest[i].startsWith("-")) {
    if (rest[i] === "-C") dir = rest[++i];
    else if (rest[i] === "-c" || rest[i] === "--git-dir" || rest[i] === "--work-tree") i++;
    i++;
  }
  if (i >= rest.length) return null;
  return { dir, sub: rest[i], args: rest.slice(i + 1) };
}

function isForcePush(args) {
  return args.some(
    (a) =>
      a === "--force" ||
      a.startsWith("--force-with-lease") ||
      a === "--force-if-includes" ||
      /^-[A-Za-z]*f[A-Za-z]*$/.test(a) ||
      (a.startsWith("+") && a.length > 1)
  );
}

const CLOUD = /(^|[\\/])(OneDrive[^\\/]*|iCloudDrive|Mobile Documents|CloudStorage|Dropbox|Google Drive)([\\/]|$)/i;
/** 경로가 클라우드 동기화 폴더 안이면 true. */
function inCloud(dir) {
  return CLOUD.test(dir);
}

// 작업 트리·.git을 바꾸지 않는 git 하위 명령. 이 밖의 git 명령은 클라우드 폴더에서 묻는다.
const GIT_READONLY = new Set([
  "status", "log", "diff", "show", "rev-parse", "ls-files", "blame", "grep", "describe", "shortlog",
  "cat-file", "ls-remote", "rev-list", "merge-base", "cherry", "help", "version",
]);
// 조회도 쓰기도 되는 하위 명령(branch·tag·config·remote)은 인자를 보고 판단한다.
const LIST_FLAGS = /^(-l|--list|-a|--all|-r|--remotes|-v|-vv|--verbose|--show-current|--verify|--contains|--no-contains|--merged|--no-merged|--points-at|--sort=.*|--format=.*|-n\d*)$/;
const BRANCH_WRITE = /^(-[dDmMcCfu]|--delete|--move|--copy|--force|--set-upstream-to(=.*)?|--unset-upstream|--edit-description|--track|--no-track)$/;
const TAG_WRITE = /^(-[dasufmF]|--delete|--annotate|--sign|--local-user(=.*)?|--force|--message(=.*)?|--file(=.*)?)$/;
const CONFIG_WRITE = /^(--unset|--unset-all|--add|--replace-all|--rename-section|--remove-section|-e|--edit)$/;
const CONFIG_READ = /^(--get|--get-all|--get-regexp|--get-urlmatch|-l|--list)$/;
const REMOTE_WRITE = new Set(["add", "rm", "remove", "rename", "set-url", "set-head", "set-branches", "prune", "update"]);

// 값을 띄어 써서 받는 옵션. 그 값은 위치 인자로 세지 않는다.
const VALUE_FLAGS = {
  branch: new Set(["--sort", "--format", "--points-at"]),
  tag: new Set(["--sort", "--format", "--points-at"]),
  config: new Set(["-f", "--file", "--blob", "--type", "--default"]),
  remote: new Set(),
};

/** git 하위 명령이 작업 트리나 .git을 바꿀 수 있으면 true. */
function gitWrites(sub, args) {
  const takesValue = VALUE_FLAGS[sub] || new Set();
  const pos = args.filter((a, i) => !a.startsWith("-") && !takesValue.has(args[i - 1]));
  const listing = args.some((a) => LIST_FLAGS.test(a));
  if (sub === "branch") return args.some((a) => BRANCH_WRITE.test(a)) || (pos.length > 0 && !listing);
  if (sub === "tag") return args.some((a) => TAG_WRITE.test(a)) || (pos.length > 0 && !listing);
  if (sub === "config") {
    if (args.includes("--global") || args.includes("--system")) return false; // 클라우드 폴더의 .git을 건드리지 않는다
    if (args.some((a) => CONFIG_WRITE.test(a))) return true;
    if (["set", "unset", "rename-section", "remove-section", "edit"].includes(pos[0])) return true;
    if (args.some((a) => CONFIG_READ.test(a)) || ["get", "list"].includes(pos[0])) return false;
    return pos.length >= 2; // git config <key> <value>
  }
  if (sub === "remote") return REMOTE_WRITE.has(pos[0]);
  return !GIT_READONLY.has(sub);
}

const INSTALL_SUBS = new Set(["install", "i", "ci", "add"]);
/** 의존성 폴더나 가상환경을 만드는 명령이면 true. */
function isInstall({ bin, args }) {
  if (["npm", "pnpm", "bun"].includes(bin)) return INSTALL_SUBS.has(args[0]);
  if (bin === "yarn") return args.length === 0 || INSTALL_SUBS.has(args[0]);
  if (/^pip3?$/.test(bin)) return args[0] === "install";
  if (bin === "uv") return ["sync", "venv", "add"].includes(args[0]) || (args[0] === "pip" && args[1] === "install");
  if (/^python[0-9.]*$/.test(bin) || bin === "py") {
    const m = args.indexOf("-m");
    return m >= 0 && (args[m + 1] === "venv" || (args[m + 1] === "pip" && args[m + 2] === "install"));
  }
  return false;
}

const SECRET_NAMES = new Set(["auth.json", "credentials.json", ".credentials.json", ".netrc", "id_rsa", "id_ed25519", "id_ecdsa"]);
/** 비밀값이 들어 있을 파일 이름이면 true. .env.example 같은 견본은 제외한다. */
function isSecretPath(file) {
  const base = String(file).split(/[\\/]/).pop().toLowerCase();
  if (base === ".env") return true;
  if (base.startsWith(".env.")) return !/\.(example|sample|template|dist)$/.test(base);
  return SECRET_NAMES.has(base) || base.endsWith(".pem");
}

// 파일 내용을 출력으로 내보내는 명령 (둘째 줄은 PowerShell·cmd)
const READERS = new Set([
  "cat", "head", "tail", "less", "more", "bat", "grep", "rg", "awk", "sed", "cut", "strings", "xxd", "od", "nl", "base64",
  "type", "gc", "get-content", "select-string", "sls", "findstr", "format-hex", "fhx",
]);
// 폴더를 바꾸는 명령 (뒤쪽은 PowerShell)
const CD = new Set(["cd", "chdir", "pushd", "set-location", "sl", "push-location"]);

/**
 * 명령을 훑어 확인이 필요한 항목을 찾는다.
 * @returns {{kind: "force-push"|"reset-hard"|"push"|"cloud-git"|"cloud-install"|"secret-read", cwd: string, remote?: string|null, what?: string}[]}
 */
function findRisks(command, cwd, shell = "bash") {
  const risks = [];
  let dir = cwd;
  for (const tokens of splitSegments(command, shell)) {
    if (CD.has(tokens[0].toLowerCase())) {
      const target = tokens.slice(1).find((a) => !a.startsWith("-"));
      if (target) dir = path.resolve(dir, target.replace(/^~(?=$|[\\/])/, process.env.HOME || process.env.USERPROFILE || "~"));
      continue;
    }
    const cmd = head(tokens);
    if (!cmd) continue;
    const git = parseGit(tokens);
    if (git) {
      const at = git.dir ? path.resolve(dir, git.dir) : dir;
      if (git.sub === "reset" && git.args.includes("--hard")) {
        const target = git.args.filter((a) => !a.startsWith("-") && a !== "--")[0] || "HEAD";
        risks.push({ kind: "reset-hard", cwd: at, target });
      } else if (git.sub === "push") {
        const remote = git.args.find((a) => !a.startsWith("-")) || null;
        risks.push({ kind: isForcePush(git.args) ? "force-push" : "push", cwd: at, remote });
      }
      if (inCloud(at) && gitWrites(git.sub, git.args)) risks.push({ kind: "cloud-git", cwd: at, what: `git ${git.sub}` });
      continue;
    }
    if (inCloud(dir) && isInstall(cmd)) risks.push({ kind: "cloud-install", cwd: dir, what: `${cmd.bin} ${cmd.args[0] || ""}`.trim() });
    if (READERS.has(cmd.bin)) {
      // PowerShell의 -Path:.env 처럼 붙여 쓴 값도 본다
      const values = cmd.args.map((a) => (/^-[\w-]+:./.test(a) ? a.slice(a.indexOf(":") + 1) : a));
      const secret = values.find((a) => !a.startsWith("-") && isSecretPath(a));
      if (secret) risks.push({ kind: "secret-read", cwd: dir, what: secret.split(/[\\/]/).pop() });
    }
  }
  return risks;
}

/** push 대상 레포의 공개 여부. 알 수 없으면 null. */
function visibility(cwd, remote) {
  const run = (bin, args) =>
    execFileSync(bin, args, { cwd, encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"] }).trim();
  let url = null;
  try {
    url = remote ? (/[:/]/.test(remote) ? remote : run("git", ["remote", "get-url", remote])) : null;
  } catch {
    url = null;
  }
  try {
    const args = ["repo", "view"];
    if (url) args.push(url);
    args.push("--json", "visibility", "-q", ".visibility");
    return run("gh", args).toUpperCase() || null;
  } catch {
    // `gh repo view`는 GraphQL을 쓴다. claude.ai 클라우드 세션은 GraphQL을 막으므로 REST로 다시 묻는다.
  }
  try {
    const slug = githubSlug(url || run("git", ["remote", "get-url", "origin"]));
    return slug ? run("gh", ["api", `repos/${slug}`, "-q", ".visibility"]).toUpperCase() || null : null;
  } catch {
    return null;
  }
}

/** 원격 URL에서 GitHub `owner/repo`를 뽑는다. GitHub가 아니면 null. */
function githubSlug(url) {
  const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(String(url || "").trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/**
 * `git reset --hard <target>`가 잃을 것이 없으면 true: 추적 파일에 커밋 안 한 변경이 없고,
 * HEAD의 커밋이 target이나 원격 브랜치에 이미 다 있다. 예약 작업이 새로 받은 저장소를
 * origin/main으로 맞추는 경우가 여기에 든다. 확인하지 못하면(저장소 아님 등) false.
 *
 * 클라우드 세션은 저장된 환경을 복원한 뒤 HEAD만 최신 main으로 옮겨서, 로컬 origin/main은
 * 아직 예전 커밋일 수 있다. 그래서 로컬 ref로 판단이 안 되면 `git ls-remote`로 원격 브랜치
 * 끝 커밋을 받아 HEAD가 그중 하나이거나 그 조상인지 본다.
 */
function resetLosesNothing(cwd, target = "HEAD", remoteTips = lsRemote) {
  const run = (args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"] }).trim();
  const ok = (args) => {
    try {
      run(args);
      return true;
    } catch {
      return false;
    }
  };
  try {
    if (run(["status", "--porcelain", "--untracked-files=no"]) !== "") return false;
    const head = run(["rev-parse", "HEAD"]);
    if (ok(["merge-base", "--is-ancestor", "HEAD", target])) return true;
    if (run(["rev-list", "--count", "HEAD", "--not", "--remotes"]) === "0") return true;
    return remoteTips(cwd).some((sha) => sha === head || ok(["merge-base", "--is-ancestor", "HEAD", sha]));
  } catch {
    return false;
  }
}

/** origin의 브랜치 끝 커밋 목록. 실패하면 빈 배열. */
function lsRemote(cwd) {
  try {
    const out = execFileSync("git", ["ls-remote", "--heads", "origin"], {
      cwd, encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"],
    });
    return out.split("\n").map((l) => l.split(/\s+/)[0]).filter((x) => /^[0-9a-f]{40}$/.test(x));
  } catch {
    return [];
  }
}

function decide(command, cwd, lookup = visibility, shell = "bash", resetSafe = resetLosesNothing) {
  const reasons = [];
  for (const risk of findRisks(command, cwd, shell)) {
    if (risk.kind === "reset-hard" && resetSafe(risk.cwd, risk.target)) continue;
    if (risk.kind === "force-push") reasons.push("force push다. 원격 이력을 덮어쓴다.");
    else if (risk.kind === "reset-hard") reasons.push("`git reset --hard`다. 커밋하지 않은 변경이 사라진다.");
    else if (risk.kind === "cloud-git" || risk.kind === "cloud-install") {
      reasons.push(`클라우드 동기화 폴더 안에서 \`${risk.what}\`이다. .git·의존성 폴더가 동기화 충돌을 만든다. 코드는 ~/dev에서 작업한다.`);
    } else if (risk.kind === "secret-read") {
      reasons.push(`비밀 파일(${risk.what}) 내용을 출력한다. 값이 대화에 들어간다. 키 이름만 필요하면 .env.example을 본다.`);
    }
    if (risk.kind === "push" || risk.kind === "force-push") {
      const vis = lookup(risk.cwd, risk.remote);
      if (vis === "PUBLIC") reasons.push("대상 레포가 PUBLIC이다. WIP·내부 문서·비밀이 섞이지 않았는지 확인한다.");
      else if (!vis) reasons.push("대상 레포의 공개 여부를 확인하지 못했다. 공개로 간주한다.");
    }
  }
  return reasons.length ? [...new Set(reasons)].join(" ") : null;
}

/** PreToolUse "ask" 결정을 stdout으로 낸다. */
function ask(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: `skywith 가드: ${reason}`,
      },
    })
  );
}

function main() {
  let input;
  try {
    input = JSON.parse(require("fs").readFileSync(0, "utf8"));
  } catch {
    process.exit(0);
  }
  if (!input || typeof input !== "object") process.exit(0);
  const command = input.tool_input && input.tool_input.command;
  const shell = { Bash: "bash", PowerShell: "powershell" }[input.tool_name];
  if (!shell || typeof command !== "string") process.exit(0);
  let reason = null;
  try {
    reason = decide(command, input.cwd || process.cwd(), visibility, shell);
  } catch (err) {
    // 파서 오류로 세션을 막지 않는다
    process.stderr.write(`skywith guard: ${err.message}\n`);
  }
  if (reason) ask(reason);
}

if (require.main === module) main();
module.exports = { splitSegments, parseGit, gitWrites, isForcePush, inCloud, isInstall, isSecretPath, findRisks, decide, ask, githubSlug, resetLosesNothing };
