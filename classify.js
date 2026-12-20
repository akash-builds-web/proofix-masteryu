// Step 1: classify every record (policy / draft / final / student fact / correction / unofficial).
const UNOFF = /\b(unofficial|rumou?rs?|hearsay|whatsapp|forwarded|group chat|telegram|social media|unverified|not verified|classmate|friend|gossip|word of mouth|i heard|heard that|screenshot)\b/i;
const CORR = /\b(correction|corrected|amended|amendment|erratum|restated|revised)\b/i;
// A gap notice is an official note saying a record or fact is not available (it proves nothing itself).
const GAP = /\b(not available|unavailable|not (?:yet )?(?:received|provided|submitted|uploaded|recorded|found|on file)|(?:is|are|was|were|remains?) missing|could(?:n't| not) be (?:found|located|verified)|no (?:record|data|information) (?:is |was )?(?:available|found|on file)|data gap|information gap|gap notice|awaiting)\b/i;

function parseTs(v) {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

export function normalizeDocs(documents) {
  if (!Array.isArray(documents) || documents.length === 0) throw new Error('documents must be a non-empty array');
  const seen = new Set();
  const out = [];
  documents.forEach((d, index) => {
    if (!d || typeof d !== 'object') return;
    const id = d.id ?? d.docId ?? d.doc_id ?? d.documentId ?? d.document_id;
    if (id === undefined || id === null || String(id) === '') return; // cannot be cited, so it is skipped
    const sid = String(id);
    if (seen.has(sid)) return; // keep the first record for a repeated id
    seen.add(sid);
    out.push({ raw: d, id: sid, text: String(d.text ?? d.content ?? d.body ?? d.record ?? d.message ?? ''), index });
  });
  if (!out.length) throw new Error('no usable documents');
  return out;
}

export function classify(docs) {
  const ids = docs.map((d) => d.id);
  return docs.map((d) => {
    const raw = d.raw;
    const meta = [raw.type, raw.kind, raw.category, raw.status, raw.source, raw.authority, raw.title, raw.label].filter(Boolean).join(' ').toLowerCase().replace(/[_\-]+/g, ' ');
    const text = d.text;
    const colon = text.indexOf(':');
    const label = (colon > -1 && colon <= 70 ? text.slice(0, colon) : text.slice(0, 60)).toLowerCase();
    const both = meta + ' ' + label;

    const unofficial = raw.official === false || /\bunofficial\b/.test(meta) || (raw.official !== true && (UNOFF.test(text) || UNOFF.test(meta)));
    let kind;
    if (unofficial) kind = 'unofficial';
    else if (/\bpolic(y|ies)\b|\bdraft\b|\bfinal\b|criteria|eligibility rules|\brules\b/.test(both) && !CORR.test(both)) kind = 'policy';
    else if (CORR.test(text) || CORR.test(meta)) kind = 'correction';
    else if (/\b(requires?|eligibility criteria|eligible (?:if|only)|criteria)\b/i.test(text) && !/\b[A-Z][a-z]+(?:'s| has| is| scored)\b/.test(text.replace(/^[A-Z][a-z]+ requires/, ''))) kind = 'policy';
    else if (GAP.test(text)) kind = 'gap';
    else kind = 'student';

    let status = null;
    if (kind === 'policy') {
      if (/\bdraft\b/.test(both)) status = 'draft';
      else if (/\bfinal\b/.test(both)) status = 'final';
      else if (/\bnot (yet )?final\b|\bpending approval\b|\bproposed\b|\bsubject to change\b|\bdraft\b/i.test(text.slice(0, 100))) status = 'draft';
      else status = 'final';
    }
    const metaRefs = [].concat(raw.corrects, raw.supersedes, raw.replaces, raw.references, raw.correction_of, raw.correctionOf, raw.amends, raw.updates, raw.target, raw.targets, raw.refers_to).flat().filter((x) => x !== undefined && x !== null && x !== '').map(String).filter((x) => ids.includes(x) && x !== d.id);
    const textRefs = ids.filter((o) => o !== d.id && new RegExp(`(?<![A-Za-z0-9])${o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`).test(text));
    const refs = [...new Set([...textRefs, ...metaRefs])];
    const ts = parseTs(raw.date || raw.timestamp || raw.createdAt || raw.updatedAt) ?? parseTs((text.match(/\b\d{4}-\d{2}-\d{2}\b/) || [])[0]);
    const replaceWords = /\b(supersede[sd]?|replace[sd]?|overrides?|updated?|revised|new version|amends?)\b/i.test(text);
    return { id: d.id, text, index: d.index, kind, status, refs, ts, replaceWords, label };
  });
}
