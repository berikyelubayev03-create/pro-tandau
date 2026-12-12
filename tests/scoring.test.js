import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUESTIONS } from '../shared/questions.js';
import { SECTORS, PROFESSIONS, VALUE_ORDER } from '../shared/catalog.js';
import {
  computeResult, matchPercent, matchLevel, interestLevel, skillLevel, missingQuestions,
} from '../shared/scoring.js';
import { buildReport } from '../shared/report.js';

// key → балл картасы бойынша жауаптар жасайды (әр шкаланың сұрақтарына балды бөледі)
function answersFor(targets, fallback = 2) {
  const answers = {};
  const byKey = {};
  for (const q of QUESTIONS) (byKey[`${q.block}:${q.key}`] ||= []).push(q.id);
  for (const q of QUESTIONS) answers[q.id] = fallback;
  for (const [k, total] of Object.entries(targets)) {
    const ids = byKey[k];
    assert.ok(ids, `unknown key ${k}`);
    let rest = total;
    ids.forEach((id, i) => {
      const left = ids.length - i;
      const v = Math.min(4, Math.max(1, Math.round(rest / left)));
      answers[id] = v;
      rest -= v;
    });
    assert.equal(rest, 0, `cannot distribute ${total} over ${k}`);
  }
  return answers;
}

test('content matches the source file: 76 questions, 36/18/12/10 per block', () => {
  assert.equal(QUESTIONS.length, 76);
  const per = [1, 2, 3, 4].map((b) => QUESTIONS.filter((q) => q.block === b).length);
  assert.deepEqual(per, [36, 18, 12, 10]);
  assert.deepEqual(QUESTIONS.map((q) => q.id), Array.from({ length: 76 }, (_, i) => i + 1));
  for (const q of QUESTIONS) assert.ok(q.kk && q.ru, `q${q.id} text`);
  assert.equal(SECTORS.length, 11);
  assert.equal(PROFESSIONS.length, 42);
  for (const s of SECTORS) assert.ok(PROFESSIONS.some((p) => p.sector === s.id));
});

test('levels follow the file thresholds', () => {
  assert.equal(interestLevel(12), 'low');
  assert.equal(interestLevel(13), 'medium');
  assert.equal(interestLevel(18), 'medium');
  assert.equal(interestLevel(19), 'high');
  assert.equal(skillLevel(6), 'weak');
  assert.equal(skillLevel(7), 'medium');
  assert.equal(skillLevel(9), 'medium');
  assert.equal(skillLevel(10), 'strong');
  assert.equal(matchLevel(49), 'low');
  assert.equal(matchLevel(50), 'medium');
  assert.equal(matchLevel(69), 'medium');
  assert.equal(matchLevel(70), 'high');
});

test('formula: 100 × (0.6 × I/24 + 0.4 × A/12)', () => {
  assert.equal(matchPercent(24, 12), 100);
  assert.equal(matchPercent(6, 3), 25);
  assert.equal(Math.round(matchPercent(18, 9)), 75);
});

test('missing answers are detected and computeResult refuses them', () => {
  const a = answersFor({});
  delete a[10];
  assert.deepEqual(missingQuestions(a), [10]);
  assert.throws(() => computeResult(a, ['income', 'growth', 'balance']));
});

test('top values must be 3 distinct known values', () => {
  const a = answersFor({ '1:R': 20 });
  assert.throws(() => computeResult(a, ['income', 'income', 'growth']));
  assert.throws(() => computeResult(a, ['income', 'growth']));
  assert.throws(() => computeResult(a, ['income', 'growth', 'nope']));
});

test('uniform answers in blocks 1–3 produce an invalid result', () => {
  const a = {};
  for (const q of QUESTIONS) a[q.id] = q.block === 4 ? (q.id % 4) + 1 : 3;
  assert.deepEqual(computeResult(a, ['income', 'growth', 'balance']), { status: 'invalid', reason: 'uniform' });
});

test('full IT-oriented profile: scores, Holland code, sector %, risks, top-5', () => {
  const a = answersFor({
    '1:R': 16, '1:I': 20, '1:A': 10, '1:S': 8, '1:E': 9, '1:C': 12,
    '2:logic': 11, '2:numbers': 9, '2:language': 6, '2:creativity': 7, '2:practice': 7, '2:organization': 8,
    '3:team': 5, '3:risk': 8, '3:discipline': 10, '3:openness': 6,
  });
  const r = computeResult(a, ['income', 'stability', 'growth']);
  assert.equal(r.status, 'completed');
  assert.deepEqual(r.types, { R: 16, I: 20, A: 10, S: 8, E: 9, C: 12 });
  assert.deepEqual(r.hollandCode, ['I', 'R', 'C']);
  const it = r.sectors.find((s) => s.id === 'it');
  assert.equal(it.interest, 18);
  assert.equal(it.ability, 9);
  assert.equal(it.percent, 75);
  assert.equal(it.level, 'high');
  // IT valuesConflict: stability
  assert.ok(it.risks.some((x) => x.type === 'valueConflict' && x.keys.includes('stability')));
  // Science: I,R + logic,numbers = (11+9)/2 = 10 → 0.45+0.333 = 78.3% (> IT)
  assert.equal(r.topSectors[0], 'science');
  assert.equal(r.sectors.find((s) => s.id === 'science').percent, 78);
  // Psychology needs team+openness, both weak → styleMismatch with both keys
  const psy = r.sectors.find((s) => s.id === 'psychology');
  assert.deepEqual(psy.risks.find((x) => x.type === 'styleMismatch').keys, ['team', 'openness']);
  // TOP-5 professions: 2 + 2 + 1 from the top sectors
  assert.equal(r.topProfessions.length, 5);
  assert.deepEqual(r.topProfessions.map((p) => p.sectorRank), [1, 1, 2, 2, 3]);
  for (const p of r.topProfessions) assert.equal(PROFESSIONS.find((x) => x.id === p.id).sector, p.sector);
  // strengths ≥10, weaknesses ≤6
  assert.deepEqual(r.strengths.map((s) => s.key), ['logic', 'discipline']);
  assert.deepEqual(r.weaknesses.map((s) => s.key), ['team', 'language', 'openness']);
});

test('ability gap risk: interest avg ≥ 19 and any key ability ≤ 6', () => {
  const a = answersFor({
    '1:A': 22, '1:E': 20, '2:creativity': 11, '2:language': 5, '3:risk': 9,
  });
  const r = computeResult(a, ['freedom', 'growth', 'flexibility']);
  const cr = r.sectors.find((s) => s.id === 'creative');
  assert.equal(cr.interest, 21);
  const gap = cr.risks.find((x) => x.type === 'abilityGap');
  assert.deepEqual(gap.keys, ['language']);
  assert.ok(!cr.risks.some((x) => x.type === 'valueConflict'));
});

test('ties: Holland code uses R-I-A-S-E-C order, sectors use interest, values, styles, then file order', () => {
  const a = answersFor({
    '1:R': 15, '1:I': 15, '1:A': 15, '1:S': 15, '1:E': 15, '1:C': 15, '2:logic': 7,
  });
  const r = computeResult(a, VALUE_ORDER.slice(0, 3));
  assert.deepEqual(r.hollandCode, ['R', 'I', 'A']);
  for (let i = 1; i < r.sectors.length; i++) {
    const p = r.sectors[i - 1]; const c = r.sectors[i];
    const key = (x) => [x.exact, x.interest, x.valueScore, x.styleScore, -x.index];
    const kp = key(p); const kc = key(c);
    const j = kp.findIndex((v, n) => v !== kc[n]);
    assert.ok(j !== -1 && kp[j] > kc[j], `${p.id} before ${c.id}`);
  }
});

test('report builds in both languages with all sections', () => {
  const a = answersFor({ '1:S': 22, '1:I': 20, '1:A': 18, '2:language': 10, '2:organization': 9, '2:practice': 5, '3:risk': 6 });
  const r = computeResult(a, ['benefit', 'growth', 'balance']);
  for (const lang of ['kk', 'ru']) {
    const rep = buildReport(r, { name: 'Аружан', grade: 10 }, lang);
    assert.match(rep.summary.text, /S-I-A/);
    assert.equal(rep.topSectors.length, 3);
    assert.equal(rep.professions.length, 5);
    assert.equal(rep.nextSteps.length, 3);
    assert.ok(rep.conclusion.includes('Аружан'));
    assert.ok(rep.disclaimer.length > 50);
    for (const p of rep.professions) assert.ok(p.desc && p.skills && p.future);
  }
});

test('numbers: "Толық сәйкес" on all three number questions gives Сандар = 12 (strong)', () => {
  const answers = answersFor({});
  for (const id of [40, 41, 42]) answers[id] = 4;
  const r = computeResult(answers, ['income', 'stability', 'growth']);
  assert.equal(r.status, 'completed');
  assert.equal(r.abilities.numbers, 12);
  assert.equal(r.abilityLevels.numbers, 'strong');
  assert.ok(r.strengths.some((s) => s.key === 'numbers'));
  // Тек 40–42 сұрақтары «Сандар» қабілетіне кіреді
  assert.deepEqual(QUESTIONS.filter((q) => q.key === 'numbers').map((q) => q.id), [40, 41, 42]);
});

test('different profiles give different top sectors (not medicine for everyone)', () => {
  const values = ['income', 'stability', 'growth'];
  const profiles = {
    it: [{ '1:I': 24, '1:R': 22, '2:logic': 12, '2:practice': 12, '3:discipline': 12 }, ['international', 'flexibility', 'growth']],
    engineering: [{ '1:R': 24, '1:I': 20, '2:practice': 12, '2:numbers': 12 }, values],
    finance: [{ '1:C': 24, '1:I': 20, '2:numbers': 12, '2:logic': 11 }, values],
    business: [{ '1:E': 24, '1:C': 22, '2:organization': 12, '2:language': 12 }, values],
    creative: [{ '1:A': 24, '1:E': 21, '2:creativity': 12, '2:language': 12 }, values],
    education: [{ '1:S': 24, '1:A': 22, '2:language': 12, '2:organization': 12 }, values],
    medicine: [{ '1:I': 23, '1:S': 23, '2:logic': 12, '2:organization': 12 }, values],
    law: [{ '1:E': 23, '1:I': 23, '2:language': 12, '2:logic': 12 }, values],
    agro: [{ '1:R': 24, '1:I': 22, '2:practice': 12, '2:logic': 12, '3:discipline': 12 }, ['stability', 'benefit', 'balance']],
  };
  const winners = new Set();
  for (const [expected, [targets, top]] of Object.entries(profiles)) {
    const r = computeResult(answersFor(targets), top);
    assert.equal(r.topSectors[0], expected, `profile ${expected} → ${r.topSectors.join(',')}`);
    winners.add(r.topSectors[0]);
  }
  assert.equal(winners.size, Object.keys(profiles).length);
});

test('IT and Agro (same types and abilities) are separated by chosen values', () => {
  const targets = { '1:R': 22, '1:I': 22, '2:practice': 11, '2:logic': 11 };
  const it = computeResult(answersFor(targets), ['international', 'flexibility', 'growth']);
  const agro = computeResult(answersFor(targets), ['stability', 'benefit', 'income']);
  assert.equal(it.topSectors[0], 'it');
  assert.equal(agro.topSectors[0], 'agro');
});

test('random answer sets spread across many sectors; no sector dominates', () => {
  // Детерминді псевдокездейсоқ генератор
  let seed = 42;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const counts = {};
  const N = 3000;
  for (let n = 0; n < N; n++) {
    const answers = {};
    for (const q of QUESTIONS) answers[q.id] = 1 + Math.floor(rand() * 4);
    const top = [...VALUE_ORDER].sort(() => rand() - 0.5).slice(0, 3);
    const r = computeResult(answers, top);
    if (r.status !== 'completed') continue;
    counts[r.topSectors[0]] = (counts[r.topSectors[0]] || 0) + 1;
  }
  assert.equal(Object.keys(counts).length, SECTORS.length, `every sector can be #1: ${JSON.stringify(counts)}`);
  for (const [k, v] of Object.entries(counts)) assert.ok(v / N < 0.2, `${k} is #1 in ${(100 * v / N).toFixed(1)}%`);
});
