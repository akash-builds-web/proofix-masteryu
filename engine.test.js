import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCase, runDecisionEngine } from './index.js';

const mk = (list) => list.map(([id, text, extra]) => ({ id, text, ...(extra || {}) }));
const POL = ['D1', 'Final policy: Nexa requires a CGPA of at least 7.0 and zero active backlogs.'];
const DRAFT = ['D2', 'Draft policy: Nexa requires a CGPA of at least 7.5.'];
const CGPA = ['D3', "Official record: Asha's CGPA is 7.2."];
const NOISE = ['D4', 'Library fine of Rs 200 was paid by Asha.'];
const BKL = ['D5', 'Official record: Asha has zero active backlogs.'];
const Q = 'Is Asha eligible for the Nexa placement drive?';
const run = (list, q = Q) => { const r = analyzeCase({ caseId: 'T', question: q, documents: mk(list) }); return { d: r.decision, e: [...r.evidence].sort() }; };

test('demo case: eligible with D1, D3, D5', async () => {
  const out = await runDecisionEngine({ caseId: 'C001', question: Q, documents: mk([POL, DRAFT, CGPA, NOISE, BKL]) });
  assert.deepEqual(out, { decision: 'eligible', evidence: ['D1', 'D3', 'D5'] });
});
test('draft is ignored even when it is stricter', () => {
  assert.deepEqual(run([DRAFT, POL, CGPA, BKL]), { d: 'eligible', e: ['D1', 'D3', 'D5'] });
});
test('CGPA below minimum -> ineligible with policy + disqualifier only', () => {
  assert.deepEqual(run([POL, ['D3', "Official record: Asha's CGPA is 6.8."], BKL]), { d: 'ineligible', e: ['D1', 'D3'] });
});
test('active backlog -> ineligible even if CGPA record is missing', () => {
  assert.deepEqual(run([POL, ['D5', 'Official record: Asha has 2 active backlogs.']]), { d: 'ineligible', e: ['D1', 'D5'] });
});
test('missing CGPA -> insufficient_info', () => {
  assert.deepEqual(run([POL, BKL, NOISE]), { d: 'insufficient_info', e: ['D1'] });
});
test('official correction replaces the earlier record', () => {
  assert.deepEqual(run([POL, CGPA, BKL, ['D6', "Registrar correction to D3: Asha's CGPA is 6.8."]]), { d: 'ineligible', e: ['D1', 'D6'] });
});
test('correction chain uses the latest correction', () => {
  const list = [POL, CGPA, BKL, ['D6', "Registrar correction to D3: Asha's CGPA is 6.8."], ['D7', "Registrar correction to D6: Asha's CGPA is 7.1."]];
  assert.deepEqual(run(list), { d: 'eligible', e: ['D1', 'D5', 'D7'] });
});
test('unofficial message cannot override official records', () => {
  assert.deepEqual(run([POL, CGPA, BKL, ['D8', 'WhatsApp forward: Asha told a friend her CGPA is 5.0']]), { d: 'eligible', e: ['D1', 'D3', 'D5'] });
});
test('equal-authority conflict -> insufficient_info', () => {
  const r = run([POL, CGPA, ['D6', "Official record: Asha's CGPA is 6.5."], BKL]);
  assert.equal(r.d, 'insufficient_info');
  assert.deepEqual(r.e, ['D1', 'D3', 'D6']);
});
test('conflict where every record is a disqualifier is still ineligible', () => {
  const r = run([POL, ['D3', "Official record: Asha's CGPA is 6.5."], ['D6', "Official record: Asha's CGPA is 6.2."], BKL]);
  assert.equal(r.d, 'ineligible');
});
test('records about another student are ignored', () => {
  const r = run([POL, CGPA, BKL, ['D9', "Official record: Ravi's CGPA is 4.0."]]);
  assert.deepEqual(r, { d: 'eligible', e: ['D1', 'D3', 'D5'] });
});
test('one changed fact reverses the outcome', () => {
  const a = run([POL, ['D3', "Official record: Asha's CGPA is 7.0."], BKL]);
  const b = run([POL, ['D3', "Official record: Asha's CGPA is 6.9."], BKL]);
  assert.equal(a.d, 'eligible'); assert.equal(b.d, 'ineligible');
});

// ---- policies with unfamiliar fields (nothing hardcoded to CGPA/backlogs)
const ORION = ['P1', 'Final policy: Orion requires attendance of at least 75% and no more than 1 disciplinary case; branch must be CSE, ECE or IT.'];
const QO = 'Is Ravi eligible for Orion?';
test('different fields, thresholds and allowed values', () => {
  const docs = [ORION, ['R1', 'Official record: Ravi attendance is 80%.'], ['R2', 'Official record: Ravi has 1 disciplinary case.'], ['R3', 'Official record: Ravi branch: ECE.']];
  assert.deepEqual(run(docs, QO), { d: 'eligible', e: ['P1', 'R1', 'R2', 'R3'] });
});
test('allowed-values violation is ineligible', () => {
  const docs = [ORION, ['R3', 'Official record: Ravi branch: Mechanical.']];
  assert.deepEqual(run(docs, QO), { d: 'ineligible', e: ['P1', 'R3'] });
});
test('upper bound violated', () => {
  const docs = [ORION, ['R2', 'Official record: Ravi has 3 disciplinary cases.']];
  assert.deepEqual(run(docs, QO), { d: 'ineligible', e: ['P1', 'R2'] });
});
test('OR condition: alternative satisfied', () => {
  const docs = [['P1', 'Final policy: Vega requires a CGPA of at least 8.0 or a completed internship.'], ['R1', "Official record: Mira's CGPA is 7.2."], ['R2', 'Official record: Mira has completed an internship.']];
  assert.deepEqual(run(docs, 'Is Mira eligible for Vega?'), { d: 'eligible', e: ['P1', 'R2'] });
});
test('OR condition: alternative unknown -> insufficient', () => {
  const docs = [['P1', 'Final policy: Vega requires a CGPA of at least 8.0 or a completed internship.'], ['R1', "Official record: Mira's CGPA is 7.2."]];
  assert.equal(run(docs, 'Is Mira eligible for Vega?').d, 'insufficient_info');
});
test('forbidden state', () => {
  const docs = [['P1', 'Final policy: Atlas requires a CGPA of at least 6.0. Students must not have a pending disciplinary case.'], ['R1', "Official record: Neel's CGPA is 8.1."], ['R2', 'Official record: Neel has a pending disciplinary case.']];
  assert.deepEqual(run(docs, 'Is Neel eligible for Atlas?'), { d: 'ineligible', e: ['P1', 'R2'] });
});
test('correction amending the policy threshold', () => {
  const docs = [POL, CGPA, BKL, ['D6', 'Official correction to D1: minimum CGPA is 7.5.']];
  assert.deepEqual(run(docs), { d: 'ineligible', e: ['D1', 'D3', 'D6'] });
});
test('gap notice: insufficient_info cites the policy and the gap notice', () => {
  const docs = [POL, BKL, ['D6', "Registrar notice: Asha's CGPA record is not available."]];
  assert.deepEqual(run(docs), { d: 'insufficient_info', e: ['D1', 'D6'] });
});
test('two final policies: question picks the right drive', () => {
  const docs = [POL, ['D2', 'Final policy: Orion requires a CGPA of at least 9.0.'], CGPA, BKL];
  assert.deepEqual(run(docs), { d: 'eligible', e: ['D1', 'D3', 'D5'] });
});
test('no final policy -> insufficient_info', () => {
  assert.equal(run([DRAFT, CGPA]).d, 'insufficient_info');
});

// ---- output contract
test('contract: evidence is 1-5 distinct known ids', () => {
  const r = analyzeCase({ question: Q, documents: mk([POL, DRAFT, CGPA, NOISE, BKL]) });
  assert.ok(r.evidence.length >= 1 && r.evidence.length <= 5);
  assert.equal(new Set(r.evidence).size, r.evidence.length);
});
test('empty packet has nothing to cite, so it throws', () => {
  assert.throws(() => analyzeCase({ question: Q, documents: [] }));
});

// ---- hidden-style cases and contract checks (added)
import { validateOutput } from './validate.js';
test('different student and fields: attendance 70% fails, 82% passes', () => {
  const O = ['P1', 'Final policy: Orion requires attendance of at least 75% and zero active backlogs.'];
  const B = ['R2', 'Official record: Ravi has zero active backlogs.'];
  assert.deepEqual(run([O, ['R1', 'Official record: Ravi attendance is 70%.'], B], 'Is Ravi eligible for Orion?'), { d: 'ineligible', e: ['P1', 'R1'] });
  assert.deepEqual(run([O, ['R1', 'Official record: Ravi attendance is 82%.'], B], 'Is Ravi eligible for Orion?'), { d: 'eligible', e: ['P1', 'R1', 'R2'] });
});
test('two drives in one packet: the question picks the policy', () => {
  const docs = [POL, ['D9', 'Final policy: Orion requires a CGPA of at least 9.0.'], CGPA, BKL];
  assert.deepEqual(run(docs, 'Is Asha eligible for the Orion placement drive?'), { d: 'ineligible', e: ['D3', 'D9'] });
});
test('only a draft policy exists -> insufficient_info', () => {
  assert.deepEqual(run([DRAFT, CGPA, BKL]), { d: 'insufficient_info', e: ['D2'] });
});
test('full 30-record packet keeps evidence at 5 or fewer', () => {
  const noise = Array.from({ length: 26 }, (_, k) => ['D' + (k + 6), `Official record: Asha paid hostel fee instalment ${k + 1}.`]);
  const docs = [POL, DRAFT, CGPA, BKL, ...noise];
  assert.equal(docs.length, 30);
  assert.deepEqual(run(docs), { d: 'eligible', e: ['D1', 'D3', 'D5'] });
});
test('repeated or missing input ids never produce an invalid response', () => {
  const r = analyzeCase({ question: Q, documents: [...mk([POL, CGPA, BKL]), { id: 'D1', text: 'repeat' }, { text: 'no id' }] });
  assert.deepEqual([...r.evidence].sort(), ['D1', 'D3', 'D5']);
  assert.equal(new Set(r.evidence).size, r.evidence.length);
});
test('output validator rejects 6 ids, unknown ids, duplicates, empty and bad decisions', () => {
  const known = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6'];
  assert.deepEqual(validateOutput({ decision: 'eligible', evidence: ['D1', 'D2', 'D3', 'D4', 'D5'] }, known), []);
  assert.ok(validateOutput({ decision: 'eligible', evidence: known }, known).length);
  assert.ok(validateOutput({ decision: 'eligible', evidence: ['D1', 'D99'] }, known).length);
  assert.ok(validateOutput({ decision: 'eligible', evidence: ['D1', 'D1'] }, known).length);
  assert.ok(validateOutput({ decision: 'eligible', evidence: [] }, known).length);
  assert.ok(validateOutput({ decision: 'maybe', evidence: ['D1'] }, known).length);
});
