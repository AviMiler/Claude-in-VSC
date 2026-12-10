// Small pure helpers the activity row builders share: scalar text, field lists, the row shape, text cutting.

const TEXT_MAX = 20000;
const PREVIEW_MAX = 120;

// Scalar value as text; '' for anything else. (v: unknown) -> string
function str(v) {
  return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';
}

function isObj(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

// First non-empty line, cut for the collapsed row. (text: string) -> string
function preview(text) {
  const line = String(text || '').split('\n').find((l) => l.trim()) || '';
  return line.length > PREVIEW_MAX ? `${line.slice(0, PREVIEW_MAX)}…` : line.trim();
}

// [[label, value]] -> [{label, value}] without the empty values.
function fieldList(pairs) {
  return pairs.map(([label, value]) => ({ label, value: str(value) })).filter((f) => f.value !== '');
}

// Builds the event, leaving out empty optional parts. (variant, title, extra?) -> event
function row(variant, title, extra) {
  const ev = { kind: 'activity', variant, title };
  for (const [k, v] of Object.entries(extra || {})) {
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    ev[k] = v;
  }
  return ev;
}

// Cuts long text at TEXT_MAX with a note of how much was left out. (text: string) -> string
function cut(text) {
  return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}\n… (נחתך: ${text.length - TEXT_MAX} תווים)` : text;
}

// Pretty JSON of any value, cut like any long text. (v: unknown) -> string
function prettyJson(v) {
  let text;
  try { text = JSON.stringify(v, null, 2); } catch { text = undefined; }
  return typeof text === 'string' ? cut(text) : '(לא ניתן להציג)';
}

module.exports = { str, isObj, preview, fieldList, row, cut, prettyJson };
