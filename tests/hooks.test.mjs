// 훅 테스트: guard-bash(위험한 git 명령 확인)와 verify-stop(완료 전 검증). 실행: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const hooks = path.join(here, '..', 'skywith', 'hooks');
const require = createRequire(import.meta.url);
const guard = require(path.join(hooks, 'guard-bash.js'));

const kinds = (cmd) => guard.findRisks(cmd, '/repo').map((r) => r.kind);

test('guard: force push 변형을 모두 잡는다', () => {
  for (const cmd of [
    'git push --force',
    'git push -f origin main',
    'git push --force-with-lease=main origin main',
    'git push -uf origin feat',
    'git push origin +main',
    'cd sub && git push --force',
    'FOO=1 git -c user.name=x push -f',
    'git status; git push origin main --force',
  ]) {
    assert.deepEqual(kinds(cmd).filter((k) => k !== 'push'), ['force-push'], cmd);
  }
});

test('guard: reset --hard를 잡고, 일반 reset은 통과시킨다', () => {
  assert.deepEqual(kinds('git reset --hard HEAD~1'), ['reset-hard']);
  assert.deepEqual(kinds('git -C ../other reset --hard'), ['reset-hard']);
  assert.deepEqual(kinds('git reset --soft HEAD~1'), []);
  assert.deepEqual(kinds('git reset HEAD file.txt'), []);
});

test('guard: 따옴표 안의 글자·다른 명령은 잡지 않는다', () => {
  assert.deepEqual(kinds('git commit -m "docs: git push --force 금지, reset --hard 금지"'), []);
  assert.deepEqual(kinds("echo 'git reset --hard'"), []);
  assert.deepEqual(kinds('git log --oneline -f'), []);
  assert.deepEqual(kinds('npm run push -- --force'), []);
  assert.deepEqual(kinds('git push origin main'), ['push']);
});

test('guard: cd·-C로 바뀐 폴더와 remote를 따라간다', () => {
  const [a] = guard.findRisks('cd pkg && git push upstream main', '/repo');
  assert.equal(a.cwd, path.resolve('/repo', 'pkg'));
  assert.equal(a.remote, 'upstream');
  const [b] = guard.findRisks('git -C /elsewhere push', '/repo');
  assert.equal(b.cwd, path.resolve('/elsewhere'));
  assert.equal(b.remote, null);
});

test('guard: PUBLIC이거나 확인 못 한 레포 push에 사유가 붙는다', () => {
  assert.equal(guard.decide('git push origin main', '/repo', () => 'PRIVATE'), null);
  assert.match(guard.decide('git push origin main', '/repo', () => null), /공개로 간주/);
  assert.match(guard.decide('git push origin main', '/repo', () => 'PUBLIC'), /PUBLIC/);
  assert.match(guard.decide('git push -f', '/repo', () => 'PRIVATE'), /force push/);
  assert.equal(guard.decide('git status && npm test', '/repo', () => 'PUBLIC'), null);
});

test('guard: 잃을 게 없는 reset --hard(깨끗한 clone을 origin에 맞추기)는 묻지 않는다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-reset-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'a');
  git('branch', 'base');
  // 깨끗하고 HEAD가 base와 같다 → 통과
  assert.equal(guard.resetLosesNothing(dir, 'base'), true);
  assert.equal(guard.decide('git reset --hard base', dir, () => 'PRIVATE'), null);
  // HEAD에만 있는 커밋이 있다 → 묻는다
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'b');
  assert.match(guard.decide('git reset --hard base', dir, () => 'PRIVATE'), /reset --hard/);
  assert.match(guard.decide('git reset --hard HEAD~1', dir, () => 'PRIVATE'), /reset --hard/);
  // 커밋 안 한 변경이 있다 → 묻는다
  fs.writeFileSync(path.join(dir, 'f.txt'), 'x');
  git('add', 'f.txt');
  assert.match(guard.decide('git reset --hard', dir, () => 'PRIVATE'), /reset --hard/);
  // 저장소가 아니거나 ref가 없다 → 묻는다
  assert.equal(guard.resetLosesNothing(os.tmpdir(), 'HEAD'), false);
  // 대상 ref가 아직 없으면(fetch 전) 원격 브랜치에 HEAD가 다 있는지 본다
  assert.equal(guard.resetLosesNothing(dir, 'nope/main'), false);
  git('reset', '-q');
  fs.rmSync(path.join(dir, 'f.txt'));
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(guard.resetLosesNothing(dir, 'nope/main'), true);
  assert.equal(guard.resetLosesNothing(dir, 'base'), true);
  // 로컬 origin/main이 예전 커밋이고 HEAD만 최신일 때(클라우드 복원): 원격 끝 커밋으로 판단한다
  git('update-ref', 'refs/remotes/origin/main', 'base');
  const headSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  assert.equal(guard.resetLosesNothing(dir, 'origin/main', () => []), false);
  assert.equal(guard.resetLosesNothing(dir, 'origin/main', () => [headSha]), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('guard: 스크립트로 실행하면 ask 결정을 JSON으로 낸다', () => {
  const run = (command) =>
    spawnSync('node', [path.join(hooks, 'guard-bash.js')], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: os.tmpdir() }),
      encoding: 'utf8',
    });
  const risky = run('git reset --hard');
  assert.equal(risky.status, 0);
  const out = JSON.parse(risky.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.equal(out.permissionDecision, 'ask');
  assert.match(out.permissionDecisionReason, /reset --hard/);
  const safe = run('git status');
  assert.equal(safe.status, 0);
  assert.equal(safe.stdout, '');
});

const MAC_OD = '/Users/u/Library/CloudStorage/OneDrive-학교/WorkSpace/app';
const WIN_OD = 'C:\\Users\\u\\OneDrive - 학교\\app';
const ICLOUD = '/Users/u/Library/Mobile Documents/com~apple~CloudDocs/WorkSpace_M';

test('guard: 클라우드 폴더를 알아본다', () => {
  for (const p of [MAC_OD, WIN_OD, ICLOUD, 'C:\\Users\\u\\iCloudDrive\\x']) assert.equal(guard.inCloud(p), true, p);
  for (const p of ['/Users/u/dev/app', 'C:\\Users\\u\\dev\\app', '/private/tmp/claude-501/-Users-u-Library-CloudStorage-OneDrive-x/scratchpad', '/Users/u/.claude/projects/-Users-u-OneDrive']) {
    assert.equal(guard.inCloud(p), false, p);
  }
});

test('guard: 클라우드 폴더 안의 git 쓰기·설치만 잡는다', () => {
  const k = (cmd, cwd) => guard.findRisks(cmd, cwd).map((r) => r.kind);
  assert.deepEqual(k('git commit -m x', MAC_OD), ['cloud-git']);
  assert.deepEqual(k('git init', ICLOUD), ['cloud-git']);
  assert.deepEqual(k('git status && git log --oneline', MAC_OD), []);
  assert.deepEqual(k('npm install', MAC_OD), ['cloud-install']);
  assert.deepEqual(k('python3 -m venv .venv && pip install -r requirements.txt', MAC_OD), ['cloud-install', 'cloud-install']);
  assert.deepEqual(k('npm run dev', MAC_OD), []);
  assert.deepEqual(k('npm install', '/Users/u/dev/app'), []);
  assert.deepEqual(k('git commit -m x', '/Users/u/dev/app'), []);
  assert.deepEqual(k('cd "' + ICLOUD + '" && git add -A', '/Users/u/dev/app'), ['cloud-git']);
  assert.deepEqual(k('git -C /Users/u/dev/app commit -m x', MAC_OD), []);
  assert.match(guard.decide('npm ci', MAC_OD), /클라우드 동기화 폴더/);
});

test('guard: 비밀 파일 이름을 가린다', () => {
  for (const p of ['.env', 'backend/.env', '.env.production', 'C:\\app\\.env.local', 'auth.json', '~/.ssh/id_rsa', 'certs/server.pem']) assert.equal(guard.isSecretPath(p), true, p);
  for (const p of ['.env.example', '.env.production.example', '.env.sample', 'env.py', 'README.md', 'package.json', 'environment.yml']) assert.equal(guard.isSecretPath(p), false, p);
});

test('guard: 비밀 파일 내용을 출력하는 명령을 잡는다', () => {
  const k = (cmd) => guard.findRisks(cmd, '/repo').map((r) => r.kind);
  assert.deepEqual(k('cat .env'), ['secret-read']);
  assert.deepEqual(k('grep -n KEY backend/.env.production'), ['secret-read']);
  assert.deepEqual(k('ls -la && head -3 auth.json'), ['secret-read']);
  assert.deepEqual(k('cat .env.example'), []);
  assert.deepEqual(k('cp .env.example .env'), []);
  assert.deepEqual(k('ls -la .env'), []);
  assert.deepEqual(k('git commit -m "cat .env 금지"'), []);
});

test('guard: Claude 인증 파일(.credentials.json)도 비밀로 본다', () => {
  assert.equal(guard.isSecretPath('~/.claude/.credentials.json'), true);
  assert.deepEqual(kinds('cat ~/.claude/.credentials.json'), ['secret-read']);
});

test('guard: 클라우드 폴더에서 branch·tag·config·remote는 쓰기일 때만 잡는다', () => {
  const k = (cmd) => guard.findRisks(cmd, MAC_OD).map((r) => r.kind);
  for (const cmd of ['git branch', 'git branch -a', 'git branch --show-current', 'git branch --merged main', 'git tag', 'git tag -l "v*"',
    'git config user.name', 'git config --get user.email', 'git config --list', 'git remote -v', 'git remote get-url origin', 'git remote show origin']) {
    assert.deepEqual(k(cmd), [], cmd);
  }
  for (const cmd of ['git branch -D main', 'git branch feat', 'git branch -m old new', 'git tag v1', 'git tag -d v1', 'git tag -a v1 -m x',
    'git config user.name x', 'git config --unset user.name', 'git config set user.name x', 'git remote add up url', 'git remote set-url origin url']) {
    assert.deepEqual(k(cmd), ['cloud-git'], cmd);
  }
});

const ps = (cmd, cwd = 'C:\\repo') => guard.findRisks(cmd, cwd, 'powershell').map((r) => r.kind);

test('guard(PowerShell): \\는 경로로, 백틱은 이스케이프로 본다', () => {
  assert.deepEqual(guard.splitSegments('Get-Content .\\backend\\.env; git status', 'powershell'), [['Get-Content', '.\\backend\\.env'], ['git', 'status']]);
  assert.deepEqual(guard.splitSegments('echo a`;b', 'powershell'), [['echo', 'a;b']]);
});

test('guard(PowerShell): 비밀 파일을 읽는 cmdlet·별칭을 잡는다', () => {
  for (const cmd of ['Get-Content .env', 'gc .\\.env', 'type C:\\app\\.env.local', 'Get-Content -Path .\\backend\\.env -Raw',
    'Select-String KEY .env', 'sls KEY .\\auth.json', 'cat ~\\.claude\\.credentials.json']) {
    assert.deepEqual(ps(cmd), ['secret-read'], cmd);
  }
  for (const cmd of ['Get-Content .env.example', 'Copy-Item .env.example .env', 'Get-ChildItem .env', 'Test-Path .env']) {
    assert.deepEqual(ps(cmd), [], cmd);
  }
});

test('guard(PowerShell): git 위험 명령과 Set-Location을 따라간다', () => {
  assert.deepEqual(ps('git reset --hard'), ['reset-hard']);
  assert.deepEqual(ps('git push -f origin main').filter((k) => k !== 'push'), ['force-push']);
  assert.deepEqual(ps('Set-Location "' + WIN_OD + '"; npm install'), ['cloud-install']);
  assert.deepEqual(ps('sl -Path "' + WIN_OD + '" && git commit -m x'), ['cloud-git']);
  assert.deepEqual(ps('git -C C:\\Users\\u\\dev\\app commit -m x', WIN_OD), []);
  assert.deepEqual(ps('git commit -m "Get-Content .env 금지"'), []);
});

test('guard(PowerShell): 변수 대입·스크립트 블록·-Param:값 안의 명령도 본다', () => {
  for (const cmd of ['$s = Get-Content .env', '$s=Get-Content .env', '$s += gc .env', 'if ($true) { Get-Content .env }',
    '1 | ForEach-Object { gc .env }', 'Get-Content -Path:.env', 'Get-Content -LiteralPath:.\\backend\\.env']) {
    assert.deepEqual(ps(cmd), ['secret-read'], cmd);
  }
  assert.deepEqual(ps('$o = git reset --hard'), ['reset-hard']);
  assert.deepEqual(ps('$o = git push -f origin main').filter((k) => k !== 'push'), ['force-push']);
  assert.deepEqual(ps('git push `\r\n  --force origin main').filter((k) => k !== 'push'), ['force-push']);
  assert.deepEqual(ps('$x = 1; Get-ChildItem'), []);
});

test('guard: 값을 받는 옵션·전역 config는 클라우드 쓰기로 보지 않는다', () => {
  const k = (cmd) => guard.findRisks(cmd, MAC_OD).map((r) => r.kind);
  for (const cmd of ['git branch --format "%(refname)"', 'git branch --sort committerdate', 'git config -f .gitmodules submodule.x.path',
    'git tag --verify v1', 'git tag -v v1', 'git config --global user.name x']) {
    assert.deepEqual(k(cmd), [], cmd);
  }
  assert.deepEqual(k('git config -f .gitmodules submodule.x.path y'), ['cloud-git']);
});

test('guard: 입력이 null이거나 이상해도 exit 0', () => {
  for (const input of ['null', '1', '"x"', '{}', '{"tool_name":"PowerShell","tool_input":null}']) {
    const r = spawnSync('node', [path.join(hooks, 'guard-bash.js')], { input, encoding: 'utf8' });
    assert.equal(r.status, 0, input);
    assert.equal(r.stdout, '', input);
  }
});

test('guard: PowerShell 도구 입력에도 ask를 내고, 다른 도구는 무시한다', () => {
  const run = (tool_name, command) =>
    spawnSync('node', [path.join(hooks, 'guard-bash.js')], {
      input: JSON.stringify({ tool_name, tool_input: { command }, cwd: os.tmpdir() }),
      encoding: 'utf8',
    });
  const risky = run('PowerShell', 'Get-Content .\\.env');
  assert.equal(risky.status, 0);
  assert.equal(JSON.parse(risky.stdout).hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(run('PowerShell', 'Get-ChildItem').stdout, '');
  assert.equal(run('Edit', 'git reset --hard').stdout, '');
});

test('hooks.json: Bash·PowerShell 모두 가드에 걸린다', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(hooks, 'hooks.json'), 'utf8'));
  const entry = cfg.hooks.PreToolUse.find((h) => h.hooks.some((x) => x.args.some((a) => a.endsWith('guard-bash.js'))));
  const re = new RegExp(`^(?:${entry.matcher})$`);
  for (const t of ['Bash', 'PowerShell']) assert.ok(re.test(t), t);
  assert.ok(!re.test('Read'));
});

test('guard-read: 비밀 파일 Read만 묻는다', () => {
  const run = (file_path) =>
    spawnSync('node', [path.join(hooks, 'guard-read.js')], { input: JSON.stringify({ tool_name: 'Read', tool_input: { file_path } }), encoding: 'utf8' });
  const secret = run('/repo/backend/.env');
  assert.equal(secret.status, 0);
  assert.equal(JSON.parse(secret.stdout).hookSpecificOutput.permissionDecision, 'ask');
  for (const p of ['/repo/.env.example', '/repo/src/app.py']) {
    const r = run(p);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
});

test('guard-read: Grep은 비밀 파일 경로나 비밀 파일을 겨냥한 glob일 때만 묻는다', () => {
  const run = (tool_input, tool_name = 'Grep') =>
    spawnSync('node', [path.join(hooks, 'guard-read.js')], { input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8' });
  const decision = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : null);
  for (const ti of [{ pattern: 'KEY', path: '/repo/backend/.env' }, { pattern: 'KEY', path: 'C:\\app\\auth.json' },
    { pattern: 'KEY', glob: '.env*' }, { pattern: 'KEY', glob: '**/.env' }, { pattern: 'KEY', glob: '*.pem' }, { pattern: 'x', glob: '{.env,src/**}' }]) {
    assert.equal(decision(run(ti)), 'ask', JSON.stringify(ti));
  }
  for (const ti of [{ pattern: 'KEY' }, { pattern: 'KEY', path: '/repo' }, { pattern: 'KEY', glob: '*.ts' }, { pattern: 'KEY', glob: '.env.example*' },
    { pattern: 'KEY', glob: '!.env' }, { pattern: 'KEY', path: '/repo/.env.example' }]) {
    const r = run(ti);
    assert.equal(r.status, 0);
    assert.equal(decision(r), null, JSON.stringify(ti));
  }
  assert.equal(decision(run({ file_path: '/repo/.env' }, 'Glob')), null, '다른 도구는 무시');
  for (const input of ['null', '1', '{"tool_name":"Grep","tool_input":null}']) {
    const r = spawnSync('node', [path.join(hooks, 'guard-read.js')], { input, encoding: 'utf8' });
    assert.equal(r.status, 0, input);
    assert.equal(r.stdout, '', input);
  }
});

test('hooks.json: Read·Grep이 guard-read에 걸린다', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(hooks, 'hooks.json'), 'utf8'));
  const entry = cfg.hooks.PreToolUse.find((h) => h.hooks.some((x) => x.args.some((a) => a.endsWith('guard-read.js'))));
  const re = new RegExp(`^(?:${entry.matcher})$`);
  for (const t of ['Read', 'Grep']) assert.ok(re.test(t), t);
  assert.ok(!re.test('Glob'));
});

function makeRepo(t, commands) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-verify-'));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-data-'));
  t.after(() => {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(data, { recursive: true, force: true });
  });
  const g = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'ignore' });
  g('init', '-q');
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'yes\n');
  if (commands) {
    fs.mkdirSync(path.join(repo, '.claude'));
    fs.writeFileSync(path.join(repo, '.claude', 'verify.json'), JSON.stringify({ commands, timeoutSec: 30 }));
  }
  g('add', '-A');
  g('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'init');
  const hook = (mode, cwd = repo) =>
    spawnSync('node', [path.join(hooks, 'verify-stop.js'), ...(mode ? [mode] : [])], {
      input: JSON.stringify({ session_id: 's1', cwd, hook_event_name: mode ? 'SessionStart' : 'Stop' }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PLUGIN_DATA: data },
    });
  return { repo, hook, g };
}

// ok.txt 내용이 yes일 때만 통과하는 검증 명령 (셸 종류와 무관하게 node로 판정)
const CHECK = `node -e "process.exit(require('fs').readFileSync('ok.txt','utf8').trim()==='yes'?0:1)"`;

test('verify: verify.json이 없으면 아무것도 하지 않는다', (t) => {
  const { repo, hook } = makeRepo(t, null);
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'no\n');
  assert.equal(hook().status, 0);
});

test('verify: 세션 시작 뒤 바뀐 게 없으면 검증을 돌리지 않는다', (t) => {
  const { hook } = makeRepo(t, ['node -e "process.exit(1)"']);
  assert.equal(hook('baseline').status, 0);
  assert.equal(hook().status, 0);
});

test('verify: 실패하면 한 번 막고, 같은 상태에서는 다시 막지 않고, 고치면 통과한다', (t) => {
  const { repo, hook } = makeRepo(t, [CHECK]);
  hook('baseline');
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'no\n');
  const blocked = hook();
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /완료 전 검증 실패/);
  assert.equal(hook().status, 0, '같은 작업 트리 상태는 다시 막지 않는다');
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'yes\n');
  assert.equal(hook().status, 0);
});

test('verify: 하위 폴더에서도, 커밋한 뒤에도 변경을 알아챈다', (t) => {
  const { repo, hook, g } = makeRepo(t, [CHECK]);
  hook('baseline');
  fs.mkdirSync(path.join(repo, 'src'));
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'no\n');
  g('add', '-A');
  g('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'break');
  assert.equal(hook(null, path.join(repo, 'src')).status, 2);
});

// ok.txt가 yes가 아니면 그 내용을 찍고 실패하는 검증 명령
const SAY = `node -e "const s=require('fs').readFileSync('ok.txt','utf8').trim(); if(s!=='yes'){console.log('bad:'+s);process.exit(1)}"`;

/** ok.txt를 바꿔 커밋해 '시작 때부터 깨진' 레포를 만든다. */
function brokenAtStart(t, value = 'no') {
  const r = makeRepo(t, [SAY]);
  fs.writeFileSync(path.join(r.repo, 'ok.txt'), `${value}\n`);
  r.g('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qam', 'broken');
  return r;
}

test('verify: 시작 때부터 같은 출력으로 실패하던 검사는 이유를 붙여 세션당 한 번만 막는다', (t) => {
  const { repo, hook } = brokenAtStart(t);
  assert.equal(hook('baseline').status, 0);
  assert.equal(hook('baseline-run').status, 0);
  fs.writeFileSync(path.join(repo, 'a.txt'), '1\n'); // 상관없는 변경
  const first = hook();
  assert.equal(first.status, 2);
  assert.match(first.stderr, /세션 시작 때도 같은 출력으로/);
  fs.writeFileSync(path.join(repo, 'a.txt'), '2\n');
  assert.equal(hook().status, 0, '같은 실패로는 다시 막지 않는다');
});

test('verify: 시작 때 실패했어도 출력이 달라지면 평소처럼 막는다', (t) => {
  const { repo, hook } = brokenAtStart(t);
  hook('baseline');
  hook('baseline-run');
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'nope\n');
  const r = hook();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /출력이 달라졌다/);
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'worse\n');
  assert.equal(hook().status, 2, '다른 실패는 계속 막는다');
});

test('verify: baseline-run 전에 이미 바뀌었으면 기준을 남기지 않고 평소처럼 막는다', (t) => {
  const { repo, hook } = brokenAtStart(t);
  hook('baseline');
  fs.writeFileSync(path.join(repo, 'a.txt'), '1\n');
  hook('baseline-run');
  const r = hook();
  assert.equal(r.status, 2);
  assert.doesNotMatch(r.stderr, /세션 시작 때도/);
});

test('verify: baseline-run이 baseline보다 먼저 돌아도 기준을 남긴다', (t) => {
  const { repo, hook } = brokenAtStart(t);
  hook('baseline-run');
  hook('baseline');
  fs.writeFileSync(path.join(repo, 'a.txt'), '1\n');
  assert.match(hook().stderr, /세션 시작 때도 같은 출력으로/);
});

test('verify: 앞 명령의 기존 실패가 뒤 명령의 새 실패를 가리지 않는다', (t) => {
  const B = `node -e "process.exit(require('fs').existsSync('b.txt')?1:0)"`;
  const { repo, hook, g } = makeRepo(t, [SAY, B]);
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'no\n');
  g('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qam', 'broken');
  hook('baseline');
  hook('baseline-run');
  fs.writeFileSync(path.join(repo, 'a.txt'), '1\n');
  assert.match(hook().stderr, /모두 세션 시작 때도/); // 기존 실패만 — 한 번 막음
  fs.writeFileSync(path.join(repo, 'a.txt'), '2\n');
  assert.equal(hook().status, 0, '같은 기존 실패는 다시 막지 않는다');
  fs.writeFileSync(path.join(repo, 'b.txt'), 'x\n'); // 뒤 명령을 새로 깨뜨림
  const r = hook();
  assert.equal(r.status, 2, '뒤 명령의 새 실패는 막는다');
  assert.match(r.stderr, /existsSync\('b\.txt'\)/);
  assert.match(r.stderr, /그 밖에 .* 세션 시작 때와 같은 출력으로/);
});

test('verify: 출력 앞부분만 바뀐 실패(3000자 넘는 출력)도 새 실패로 본다', (t) => {
  const LONG = `node -e "const s=require('fs').readFileSync('ok.txt','utf8').trim(); if(s!=='yes'){console.log('bad:'+s+'\\n'+'x'.repeat(5000));process.exit(1)}"`;
  const { repo, hook, g } = makeRepo(t, [LONG]);
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'no\n');
  g('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qam', 'broken');
  hook('baseline');
  hook('baseline-run');
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'nope\n');
  const r = hook();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /출력이 달라졌다/);
});

test('verify: 시간 초과는 기존 실패로 보지 않는다', (t) => {
  const SLOW = `node -e "setTimeout(()=>{},5000)"`;
  const repo0 = makeRepo(t, [SLOW]);
  fs.writeFileSync(path.join(repo0.repo, '.claude', 'verify.json'), JSON.stringify({ commands: [SLOW], timeoutSec: 1 }));
  repo0.g('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qam', 'slow');
  repo0.hook('baseline');
  repo0.hook('baseline-run');
  fs.writeFileSync(path.join(repo0.repo, 'a.txt'), '1\n');
  const first = repo0.hook();
  assert.equal(first.status, 2);
  assert.doesNotMatch(first.stderr, /세션 시작 때도/);
  fs.writeFileSync(path.join(repo0.repo, 'a.txt'), '2\n');
  assert.equal(repo0.hook().status, 2, '시간 초과는 매번 막는다');
});

test('verify: session_id가 없으면 기존 실패 구분을 쓰지 않는다', (t) => {
  const { repo, hook, g } = makeRepo(t, [SAY]);
  fs.writeFileSync(path.join(repo, 'ok.txt'), 'no\n');
  g('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qam', 'broken');
  const anon = (mode) =>
    spawnSync('node', [path.join(hooks, 'verify-stop.js'), ...(mode ? [mode] : [])], {
      input: JSON.stringify({ cwd: repo }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PLUGIN_DATA: path.join(repo, '..', path.basename(repo) + '-data') },
    });
  t.after(() => fs.rmSync(path.join(repo, '..', path.basename(repo) + '-data'), { recursive: true, force: true }));
  anon('baseline');
  anon('baseline-run');
  fs.writeFileSync(path.join(repo, 'a.txt'), '1\n');
  const r = anon();
  assert.equal(r.status, 2);
  assert.doesNotMatch(r.stderr, /세션 시작 때도/);
  void hook;
});

test('guard-read: glob은 중괄호를 펼쳐 비밀 파일 이름에 실제로 맞춰 본다', () => {
  const g = require(path.join(hooks, 'guard-read.js'));
  for (const p of ['*.{pem,ts}', '*.{pem,key}', '**/*.env.local', '*env*', '*env', '.en[v]', 'id_rsa*', 'auth*.json', 'credentials*', '*.env']) {
    assert.ok(g.secretGlob(p), p);
  }
  for (const p of ['.env.{example,sample}', '.env.example*', '.env?', '*.envrc', '**', '*', 'src/**', '[ab].txt', '*.md']) {
    assert.equal(g.secretGlob(p), null, p);
  }
});

test('verify: 실패 지문은 실행 시간·시각을 무시한다', () => {
  const verify = require(path.join(hooks, 'verify-stop.js'));
  const a = verify.failureSig({ command: 'node --test', code: 1, output: '✖ x (4.11ms)\nduration_ms 4639.43\nat 2026-12-03T09:00:01.123Z' });
  const b = verify.failureSig({ command: 'node --test', code: 1, output: '✖ x (5.02ms)\nduration_ms 4989.27\nat 2026-12-03T09:05:44.901Z' });
  const c = verify.failureSig({ command: 'node --test', code: 1, output: '✖ y (5.02ms)\nduration_ms 4989.27' });
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('guard: 원격 URL에서 GitHub owner/repo를 뽑는다 (클라우드 REST 폴백용)', () => {
  assert.equal(guard.githubSlug('https://github.com/SkyWith628/contest-hub'), 'SkyWith628/contest-hub');
  assert.equal(guard.githubSlug('https://github.com/SkyWith628/contest-hub.git'), 'SkyWith628/contest-hub');
  assert.equal(guard.githubSlug('git@github.com:SkyWith628/skywith-marketplace.git'), 'SkyWith628/skywith-marketplace');
  assert.equal(guard.githubSlug('https://gitlab.com/a/b'), null);
  assert.equal(guard.githubSlug(''), null);
});
