// Best-effort parser for a JSON object that is still being streamed (a tool_use input arriving as
// `input_json_delta` pieces). Pure: no vscode, never throws.

const ENDS_IN_NUMBER = /[:,[]\s*(?:-|-?\d[\d.eE+-]*)$/;
const MAX_ATTEMPTS = 4; // closing attempts per call (the text is re-scanned for each)

// (text: string) -> the object it holds so far, or null when it cannot be read as an object.
// The unfinished tail is dropped or closed: an open string is closed, a key without a value or a
// cut-off literal falls back to the last complete member.
function parsePartialJson(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim();
  if (!s.startsWith('{')) return null;
  const whole = asObject(s);
  if (whole) return whole;

  // One pass: the closers needed at the end, and at every comma outside a string.
  const stack = [];
  const commas = []; // {at, closers}
  let inString = false;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') stack.push('}');
    else if (c === '[') stack.push(']');
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ',') commas.push({ at: i, closers: stack.slice().reverse().join('') });
  }
  const attempts = [];
  let tail = s;
  if (inString) {
    if (escaped) tail = tail.slice(0, -1); // a lone backslash cannot be closed
    tail += '"';
  }
  // A number at the very end may be cut mid-way (12 of 120): it is not closed as it is; the
  // member (or array item) is dropped by falling back to the last comma.
  if (inString || !ENDS_IN_NUMBER.test(s)) attempts.push(tail + stack.slice().reverse().join(''));
  for (let k = commas.length - 1; k >= 0 && attempts.length < MAX_ATTEMPTS - 1; k--) {
    attempts.push(s.slice(0, commas[k].at) + commas[k].closers);
  }
  attempts.push('{}');
  for (const candidate of attempts) {
    const parsed = asObject(candidate);
    if (parsed) return parsed;
  }
  return null;
}

function asObject(text) {
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

module.exports = { parsePartialJson };
