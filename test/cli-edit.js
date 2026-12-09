// Test oracle: simulates what the claude CLI's Edit tool does to a file (read from CLI 2.1.181 / 2.1.314).
// Normalizes CRLF to LF, needs exactly one exact match of old_string, replaces, then writes the whole file in
// the line endings detected from the first 4096 raw chars (CRLF only when CRLF lines outnumber bare LF lines).

function cliEdit(disk, { old_string: old, new_string: next }) {
  const lf = disk.replace(/\r\n/g, '\n');
  const head = disk.slice(0, 4096);
  const crlf = (head.match(/\r\n/g) || []).length;
  const bareLf = (head.match(/\n/g) || []).length - crlf;
  const at = lf.indexOf(old);
  if (!old || at < 0) throw new Error('cliEdit: old_string not found');
  if (lf.indexOf(old, at + 1) >= 0) throw new Error('cliEdit: old_string is not unique');
  const text = lf.slice(0, at) + next + lf.slice(at + old.length);
  return crlf > bareLf ? text.replace(/\r\n/g, '\n').split('\n').join('\r\n') : text;
}

module.exports = { cliEdit };
