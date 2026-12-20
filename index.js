// Generic, deterministic decision pipeline. No case-specific rules live here.
import { normalizeDocs, classify } from './classify.js';
import { resolveAuthority } from './authority.js';
import { evalCondition } from './evaluate.js';
import { selectEvidence } from './evidence.js';
import { validateOutput } from './validate.js';
import { locate } from './util.js';

const condKeys = (c) => (c.any ? c.any.flatMap(condKeys) : [c.keys || []]);

export function analyzeCase(body) {
  const input = typeof body === 'string' ? JSON.parse(body) : body;
  if (!input || typeof input !== 'object') throw new Error('invalid body');
  const docs = normalizeDocs(input.documents ?? input.docs ?? input.records);
  const knownIds = docs.map((d) => d.id);
  const question = String(input.question ?? '');
  const recs = classify(docs);
  const auth = resolveAuthority(recs, question);
  const trace = { caseId: input.caseId ?? input.case_id ?? null, classified: recs.map((r) => ({ id: r.id, kind: r.kind, status: r.status })), ignored: auth.ignored, notes: auth.notes, conditions: [] };

  let decision, evidence;
  if (!auth.policy) {
    decision = 'insufficient_info';
    evidence = (auth.policyConflict || auth.drafts.slice(0, 1)).slice(0, 5);
    if (!evidence.length) evidence = [knownIds[0]];
    trace.reason = auth.policyConflict ? 'conflicting final policies' : 'no authoritative final policy';
  } else {
    const results = auth.policy.conditions.map((c) => evalCondition(c, auth.facts));
    trace.conditions = results.map((r) => ({ field: r.field, op: r.op, expected: r.expected, status: r.status, evidence: r.alts[0] || r.conflict, reason: r.reason }));
    const unparsed = auth.policy.unparsed;
    if (results.some((r) => r.status === 'violated')) decision = 'ineligible';
    else if (!results.length || unparsed.length || results.some((r) => r.status !== 'satisfied')) decision = 'insufficient_info';
    else decision = 'eligible';
    if (unparsed.length) trace.unparsed = unparsed;
    evidence = selectEvidence(decision, results, auth.policy.ids, { ids: unparsed.map((u) => u.source) });
    if (decision === 'insufficient_info' && !evidence.length) evidence = auth.policy.ids;
    // insufficient_info: when a missing fact has an official gap notice (and no conflict is cited), cite the notice
    if (decision === 'insufficient_info' && !results.some((r) => r.status === 'conflict')) {
      results.forEach((r, i) => {
        if (r.status !== 'unknown') return;
        const g = auth.gaps.find((x) => condKeys(auth.policy.conditions[i]).some((k) => k.length && locate(x.text, k)));
        if (g) evidence = [...evidence, g.id];
      });
    }
    // an amended clause that affects the decision: cite the original policy together with the amendment
    const [baseId, ...amendIds] = auth.policy.ids;
    if (amendIds.some((id) => evidence.includes(id)) && !evidence.includes(baseId)) evidence = [baseId, ...evidence];
  }
  evidence = [...new Set(evidence)].slice(0, 5);
  const out = { decision, evidence };
  const errs = validateOutput(out, knownIds);
  if (errs.length) { out.decision = 'insufficient_info'; out.evidence = [knownIds[0]]; trace.validation = errs; }
  return { ...out, trace };
}

export async function runDecisionEngine(body) {
  const { decision, evidence } = analyzeCase(body);
  return { decision, evidence };
}
