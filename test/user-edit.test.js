// R-2 pure logic (src/diff/user-edit.js): when is the review text "edited", the smallest Edit that turns the
// file on disk into the user's version, and what answer goes back to the CLI. Expected values are literals.
const test = require('node:test');
const assert = require('node:assert');
const { normalizeText, isEdited, minimalEdit, userVersionDecision } = require('../src/diff/user-edit');
const { cliEdit } = require('./cli-edit');

// The text after applying an edit to `disk`; fails unless old_string occurs exactly once (the CLI's rule).
function applyOnce(disk, { old_string: old, new_string: next }) {
  const at = disk.indexOf(old);
  assert.ok(old.length > 0, 'old_string is not empty');
  assert.ok(at >= 0, 'old_string occurs in the file');
  assert.strictEqual(disk.indexOf(old, at + 1), -1, 'old_string occurs exactly once');
  return disk.slice(0, at) + next + disk.slice(at + old.length);
}
const toCrlf = (s) => s.replace(/\n/g, '\r\n');

test('normalizeText turns CRLF into LF and leaves LF alone', () => {
  assert.strictEqual(normalizeText('a\r\nb\nc'), 'a\nb\nc');
});

test('isEdited ignores line-ending differences but sees any other difference', () => {
  assert.strictEqual(isEdited('a\r\nb', 'a\nb'), false);
  assert.strictEqual(isEdited('a\nb', 'a\nb'), false);
  assert.strictEqual(isEdited('a\nb ', 'a\nb'), true);
  assert.strictEqual(isEdited('a\nb\n', 'a\nb'), true);
});

// [name, disk, user text, expected old_string, expected new_string]
const MINIMAL = [
  ['one line in the middle', 'a\nb\nc\nd', 'a\nB\nc\nd', 'b', 'B'],
  ['first line', 'a\nb\nc', 'X\nb\nc', 'a', 'X'],
  ['last line', 'a\nb\nc', 'a\nb\nZ', 'c', 'Z'],
  ['inside a line: widened to the whole line', 'foo bar baz\nx', 'foo qux baz\nx', 'foo bar baz', 'foo qux baz'],
  ['a deleted line takes its line break with it', 'a\nb\nc', 'a\nc', 'b\n', ''],
  ['an inserted line is anchored on the line above', 'a\nc', 'a\nb\nc', 'a\n', 'a\nb\n'],
  ['a line added at the end', 'a\nb', 'a\nb\nc', 'b', 'b\nc'],
  ['a duplicated line is widened upwards until it is unique', 'x\nfoo\ny\nfoo\nz', 'x\nfoo\ny\nFOO\nz', 'y\nfoo', 'y\nFOO'],
  ['everything duplicated falls back to the whole file', 'a\na\na', 'a\na\nb', 'a\na\na', 'a\na\nb'],
  ['a file that starts with an empty line, change after it', '\nb', '\nB', 'b', 'B'],
  ['a file that starts with an empty line, new text before it', '\nb', 'X\nb', '\nb', 'X\nb'],
  ['the text contains a dollar pattern', 'a\nb', 'a\n$&', 'b', '$&'],
];
for (const [name, disk, user, oldString, newString] of MINIMAL) {
  test(`minimalEdit: ${name}`, () => {
    const edit = minimalEdit(disk, user);
    assert.deepStrictEqual(edit, { old_string: oldString, new_string: newString });
    assert.strictEqual(applyOnce(disk, edit), user);
  });
}

// The CLI matches old_string in the LF-normalized file, so the strings are LF-only on a CRLF disk and the CLI
// writes the file's own line endings back.
const lfOnly = (e) => !/\r/.test(e.old_string + e.new_string);

test('minimalEdit on a CRLF file: LF-only strings that the CLI turns into the user text in CRLF', () => {
  const disk = 'a\r\nb\r\nc\r\nd';
  const edit = minimalEdit(disk, 'a\nb\nX\nY\nd');
  assert.deepStrictEqual(edit, { old_string: 'c', new_string: 'X\nY' });
  assert.ok(lfOnly(edit));
  assert.strictEqual(cliEdit(disk, edit), 'a\r\nb\r\nX\r\nY\r\nd');
  const del = minimalEdit(disk, toCrlf('a\nc\nd'));
  assert.deepStrictEqual(del, { old_string: 'b\n', new_string: '' });
  assert.strictEqual(cliEdit(disk, del), 'a\r\nc\r\nd');
});

test('minimalEdit on a CRLF file: a multi-line region is LF-only and unique in the normalized disk', () => {
  const disk = 'a\r\nb\r\nc\r\nd\r\ne';
  const edit = minimalEdit(disk, 'a\nB\nc\nD\ne');
  assert.deepStrictEqual(edit, { old_string: 'b\nc\nd', new_string: 'B\nc\nD' });
  assert.strictEqual(cliEdit(disk, edit), 'a\r\nB\r\nc\r\nD\r\ne');
});

test('minimalEdit on a CRLF file: uniqueness is judged in the normalized text', () => {
  const disk = 'x\r\nfoo\r\ny\r\nfoo\r\nz';
  const edit = minimalEdit(disk, 'x\nfoo\ny\nFOO\nz');
  assert.deepStrictEqual(edit, { old_string: 'y\nfoo', new_string: 'y\nFOO' });
  assert.strictEqual(cliEdit(disk, edit), 'x\r\nfoo\r\ny\r\nFOO\r\nz');
});

const EDIT_INPUT = { file_path: '/p/a.js', old_string: 'b\nc', new_string: 'B\nc', replace_all: false };
const DISK = 'a\nb\nc\nd\ne';
const PROPOSAL = 'a\nB\nc\nd\ne';
const decide = (over) => userVersionDecision({ tool: 'Edit', input: EDIT_INPUT, openedDisk: DISK, diskNow: DISK, proposal: PROPOSAL, userText: PROPOSAL, ...over });

test('decision: the file changed on disk since the review opened -> diskChanged, whatever the user wrote', () => {
  assert.deepStrictEqual(decide({ diskNow: 'a\nb\nc\nd\nE', userText: 'a\nB\nc\nd\ne!' }), { kind: 'diskChanged' });
});

test('decision: a file deleted since the review opened counts as changed on disk', () => {
  assert.deepStrictEqual(decide({ diskNow: '', userText: 'x' }), { kind: 'diskChanged' });
});

test('decision: the user text equals the proposal (even with other line endings) -> allow with the original input, not edited', () => {
  const same = decide({ userText: toCrlf(PROPOSAL) });
  assert.strictEqual(same.behavior, 'allow');
  assert.strictEqual(same.updatedInput, EDIT_INPUT);
  assert.strictEqual(same.edited, undefined);
});

test('decision: the user undid the whole change -> deny with an English message', () => {
  const back = decide({ userText: toCrlf(DISK) });
  assert.strictEqual(back.behavior, 'deny');
  assert.match(back.message, /^[\x20-\x7E]+$/);
  assert.match(back.message, /nothing was written/);
  assert.strictEqual(back.backToDisk, true);
});

test('decision: Edit with an edit outside the original old_string region rewrites old_string and new_string', () => {
  const d = decide({ userText: 'a\nB\nc\nd\nE' });
  assert.strictEqual(d.behavior, 'allow');
  assert.strictEqual(d.edited, true);
  assert.deepStrictEqual(d.updatedInput, { file_path: '/p/a.js', old_string: 'b\nc\nd\ne', new_string: 'B\nc\nd\nE' });
  assert.strictEqual(applyOnce(DISK, d.updatedInput), 'a\nB\nc\nd\nE');
});

test('decision: Edit where the user changed the proposed lines themselves', () => {
  const d = decide({ userText: 'a\nBB\nc\nd\ne' });
  assert.deepStrictEqual(d.updatedInput, { file_path: '/p/a.js', old_string: 'b', new_string: 'BB' });
  assert.strictEqual(d.edited, true);
});

test('decision: Edit at the very start and the very end of the file', () => {
  const start = decide({ userText: 'A\nB\nc\nd\ne' });
  assert.strictEqual(applyOnce(DISK, start.updatedInput), 'A\nB\nc\nd\ne');
  const end = decide({ userText: 'a\nB\nc\nd\ne\nf' });
  assert.strictEqual(applyOnce(DISK, end.updatedInput), 'a\nB\nc\nd\ne\nf');
});

test('decision: Edit on a CRLF file sends LF strings that the CLI turns into the user text in CRLF', () => {
  const disk = 'a\r\nb\r\nc\r\nd\r\ne';
  const d = decide({ openedDisk: disk, diskNow: disk, proposal: 'a\r\nB\r\nc\r\nd\r\ne', userText: 'a\nB\nc\nd\nE' });
  assert.strictEqual(cliEdit(disk, d.updatedInput), 'a\r\nB\r\nc\r\nd\r\nE');
  assert.strictEqual(d.updatedInput.old_string, 'b\nc\nd\ne');
  assert.ok(lfOnly(d.updatedInput));
});

test('decision: Edit with a duplicated line is widened until old_string is unique', () => {
  const disk = 'x\nfoo\ny\nfoo\nz';
  const input = { file_path: '/p/a.js', old_string: 'y\nfoo\nz', new_string: 'y\nbar\nz' };
  const d = decide({ input, openedDisk: disk, diskNow: disk, proposal: 'x\nfoo\ny\nbar\nz', userText: 'x\nfoo\ny\nbaz\nz' });
  assert.deepStrictEqual(d.updatedInput, { file_path: '/p/a.js', old_string: 'y\nfoo', new_string: 'y\nbaz' });
});

test('decision: a Write over an existing file sends the user text as content and keeps the other fields', () => {
  const input = { file_path: '/p/a.js', content: 'a\nB\nc' };
  const d = userVersionDecision({ tool: 'Write', input, openedDisk: 'a\nb\nc', diskNow: 'a\nb\nc', proposal: 'a\nB\nc', userText: 'a\nB\nC' });
  assert.deepStrictEqual(d, { behavior: 'allow', updatedInput: { file_path: '/p/a.js', content: 'a\nB\nC' }, edited: true });
});

test('decision: a Write of a new file (empty disk) takes the user text', () => {
  const input = { file_path: '/p/new.js', content: 'hello world' };
  const d = userVersionDecision({ tool: 'Write', input, openedDisk: '', diskNow: '', proposal: 'hello world', userText: 'hello' });
  assert.deepStrictEqual(d.updatedInput, { file_path: '/p/new.js', content: 'hello' });
  assert.strictEqual(d.edited, true);
});

test('decision: a Write of a new file emptied by the user is back to the (empty) disk -> deny', () => {
  const input = { file_path: '/p/new.js', content: 'hello world' };
  const d = userVersionDecision({ tool: 'Write', input, openedDisk: '', diskNow: '', proposal: 'hello world', userText: '' });
  assert.strictEqual(d.behavior, 'deny');
  assert.strictEqual(d.backToDisk, true);
});

test('decision: a Write keeps the line endings of the proposal, whatever the editor reports', () => {
  const lf = userVersionDecision({ tool: 'Write', input: { content: 'a\nb' }, openedDisk: 'x', diskNow: 'x', proposal: 'a\nb', userText: 'a\r\nB' });
  assert.strictEqual(lf.updatedInput.content, 'a\nB');
  const crlf = userVersionDecision({ tool: 'Write', input: { content: 'a\r\nb' }, openedDisk: 'x', diskNow: 'x', proposal: 'a\r\nb', userText: 'a\nB' });
  assert.strictEqual(crlf.updatedInput.content, 'a\r\nB');
});

test('decision: a Write of a new file that appeared on disk meanwhile (openedDisk empty, diskNow not) is diskChanged', () => {
  const d = userVersionDecision({ tool: 'Write', input: { content: 'n' }, openedDisk: '', diskNow: 'someone wrote this', proposal: 'n', userText: 'mine' });
  assert.deepStrictEqual(d, { kind: 'diskChanged' });
});

test('minimalEdit on a disk with mixed line endings: the CLI writes the user text in its detected majority EOL', () => {
  const crlfMajority = 'a\r\nb\r\nc\nd';
  const e1 = minimalEdit(crlfMajority, 'a\nb\nC\nd');
  assert.ok(lfOnly(e1));
  assert.strictEqual(cliEdit(crlfMajority, e1), 'a\r\nb\r\nC\r\nd');
  const lfMajority = 'a\r\nb\nc\nd';
  const e2 = minimalEdit(lfMajority, 'a\nb\nC\nd');
  assert.ok(lfOnly(e2));
  assert.strictEqual(cliEdit(lfMajority, e2), 'a\nb\nC\nd');
});

test('minimalEdit of an empty disk gives an empty old_string (unreachable: a review needs a non-empty old_string in the file)', () => {
  assert.deepStrictEqual(minimalEdit('', 'x'), { old_string: '', new_string: 'x' });
});
