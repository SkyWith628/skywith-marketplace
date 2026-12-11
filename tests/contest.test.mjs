// 공모전 스킬(contest-*) 검사. 실행: node --test
// 이 저장소는 공개라서 개인 값이 섞이지 않았는지, 스크립트가 문법 오류 없이 읽히는지 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const skillsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skywith', 'skills');
const contestSkills = fs.readdirSync(skillsDir).filter((d) => d.startsWith('contest-'));

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : [p];
  });
}

test('공모전: 단계 스킬이 모두 있다', () => {
  const expected = ['kit', 'kickoff', 'rules', 'research', 'topic', 'plan', 'video', 'voice', 'writeup', 'submit', 'judge', 'retro'];
  const missing = expected.filter((s) => !fs.existsSync(path.join(skillsDir, `contest-${s}`, 'SKILL.md')));
  assert.deepEqual(missing, []);
});

test('공모전: 공개 저장소에 개인 값·비밀이 없다', () => {
  const patterns = [
    [/[A-Za-z0-9._%+-]+@(?!anthropic\.com|example\.com)[A-Za-z0-9.-]+\.[a-z]{2,}/, '이메일 주소'],
    [/sk_[A-Za-z0-9]{20,}|xi-api-key:\s*[A-Za-z0-9]{16,}/, 'API 키'],
    [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/, '아티팩트·문서 UUID'],
    [/voice_id\s*[:=]\s*["']?[A-Za-z0-9]{20}\b/, 'voice_id 값'],
    [/학번\s*[:：]\s*\d/, '학번 값'],
  ];
  const hits = [];
  for (const s of contestSkills) {
    for (const f of files(path.join(skillsDir, s))) {
      const text = fs.readFileSync(f, 'utf8');
      for (const [re, label] of patterns) if (re.test(text)) hits.push(`${path.relative(skillsDir, f)}: ${label}`);
    }
  }
  assert.deepEqual(hits, []);
});

test('공모전: 스크립트 문법', () => {
  const scripts = contestSkills.flatMap((s) => {
    const d = path.join(skillsDir, s, 'scripts');
    return fs.existsSync(d) ? files(d) : [];
  });
  assert.ok(scripts.length >= 4, '스크립트를 찾지 못했다');
  const broken = [];
  for (const f of scripts) {
    let r;
    if (f.endsWith('.mjs') || f.endsWith('.js')) r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
    else if (f.endsWith('.py')) {
      const py = process.platform === 'win32' ? 'python' : 'python3';
      r = spawnSync(py, ['-c', 'import ast,sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())', f], { encoding: 'utf8' });
      if (r.error) continue; // 파이썬이 없는 기기에서는 건너뛴다
    } else continue;
    if (r.status !== 0) broken.push(`${path.relative(skillsDir, f)}: ${(r.stderr || '').split('\n')[0]}`);
  }
  assert.deepEqual(broken, []);
});
