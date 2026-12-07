// Pure logic of R-2 (the user edits Claude's proposed change in the review diff before approving): when the
// review text counts as edited, the smallest Edit that turns the file on disk into the user's version, and the
// permission answer for "approve my version". No vscode here, so it is unit-tested directly.

const BACK_TO_DISK_MESSAGE = 'The user edited the proposed change back to the current file content, so nothing was written.';

// Line endings as LF only (VS Code normalizes a mixed-EOL document on load, so raw compares give false hits).
function normalizeText(text) {
  return String(text || '').replace(/\r\n/g, '\n');
}

function withEol(text, eol) {
  const lf = normalizeText(text);
  return eol === '\r\n' ? lf.replace(/\n/g, '\r\n') : lf;
}

// Is the text in the review document different from what Claude proposed (ignoring line endings)?
function isEdited(current, proposal) {
  return normalizeText(current) !== normalizeText(proposal);
}

// Start of the line that holds char `idx` (a "\n" belongs to the line it ends).
const lineStart = (s, idx) => (idx <= 0 ? 0 : s.lastIndexOf('\n', idx - 1) + 1);

// End (exclusive, before the line break) of the line that follows the one that holds position `e`; null at the last line.
function nextLineEnd(s, e) {
  const cur = s.indexOf('\n', e);
  if (cur < 0) return null;
  const next = s.indexOf('\n', cur + 1);
  const n = next < 0 ? s.length : next;
  return n > cur + 1 && s[n - 1] === '\r' ? n - 1 : n;
}

// The smallest {old_string, new_string} that turns `disk` into `userText`: the changed middle (common prefix
// and suffix stripped), widened to whole lines and then line by line until old_string is non-empty and occurs
// once in `disk`; the whole file when nothing smaller is unique. The user text is converted to the line endings
// of `disk` first, so old_string matches the disk bytes. Invariant: replacing the one occurrence of old_string
// in `disk` by new_string gives the user text in the disk's line endings.
function minimalEdit(disk, userText) {
  const d = String(disk || '');
  // A disk with mixed line endings gets CRLF throughout: accepted, VS Code already normalizes the document's EOL.
  // An empty `d` gives an empty old_string; unreachable, because a review needs a non-empty old_string in the file.
  const u = withEol(userText, d.includes('\r\n') ? '\r\n' : '\n');
  const max = Math.min(d.length, u.length);
  let p = 0;
  while (p < max && d[p] === u[p]) p += 1;
  let s = 0;
  while (s < max - p && d[d.length - 1 - s] === u[u.length - 1 - s]) s += 1;
  const oldEnd = d.length - s;
  let start = p === 0 ? 0 : d.lastIndexOf('\n', p - 1) + 1;
  let end = oldEnd;
  if (oldEnd < d.length && d[oldEnd - 1] !== '\n') {
    const nl = d.indexOf('\n', oldEnd);
    end = nl < 0 ? d.length : nl;
    if (nl > oldEnd && d[nl - 1] === '\r') end = nl - 1;
  }
  const unique = (old) => old !== '' && d.indexOf(old, d.indexOf(old) + 1) < 0;
  let up = true; // widen upwards first, then downwards, alternating while both are possible
  while (!unique(d.slice(start, end)) && (start > 0 || end < d.length)) {
    const above = start > 0 ? lineStart(d, start - 1) : null;
    const below = end < d.length ? nextLineEnd(d, end) : null;
    if (above !== null && (up || below === null)) start = above;
    else if (below !== null) end = below;
    else break;
    up = !up;
  }
  return { old_string: d.slice(start, end), new_string: u.slice(start, u.length - (d.length - end)) };
}

// The answer for "approve my version". tool: 'Write' | 'Edit'; input: the CLI's tool input; openedDisk: the
// file text when the review opened; diskNow: the file text now; proposal: the whole proposed file text;
// userText: the text of the review document. Returns {kind: 'diskChanged'} (the file changed under the review:
// send nothing), {behavior: 'deny', message, backToDisk?} (`backToDisk`: the user's text equals the file), or {behavior: 'allow', updatedInput, edited?} (`edited` is set
// when updatedInput differs from the CLI's own proposal).
function userVersionDecision({ tool, input, openedDisk, diskNow, proposal, userText }) {
  if (diskNow !== openedDisk) return { kind: 'diskChanged' };
  const mine = normalizeText(userText);
  if (mine === normalizeText(diskNow)) return { behavior: 'deny', message: BACK_TO_DISK_MESSAGE, backToDisk: true };
  if (mine === normalizeText(proposal)) return { behavior: 'allow', updatedInput: input };
  if (tool === 'Write') {
    const content = withEol(userText, String(proposal).includes('\r\n') ? '\r\n' : '\n');
    return { behavior: 'allow', updatedInput: { ...input, content }, edited: true };
  }
  const { replace_all: _unused, ...rest } = input;
  return { behavior: 'allow', updatedInput: { ...rest, ...minimalEdit(diskNow, userText) }, edited: true };
}

module.exports = { normalizeText, isEdited, minimalEdit, userVersionDecision };
