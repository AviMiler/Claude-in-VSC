const test = require('node:test');
const assert = require('node:assert');
const { diffBlocks, applyBlocks, reviewTexts, decision } = require('../src/diff/blocks');

const before = 'a\nb\nc\nd\ne\nf';
const after = 'a\nB\nc\nd\ne2\ne3\nf';

test('two separate changes become two blocks', () => {
  const blocks = diffBlocks(before, after);
  assert.strictEqual(blocks.length, 2);
  assert.deepStrictEqual(blocks[0], { oldStart: 1, oldCount: 1, newStart: 1, newCount: 1, newLines: ['B'] });
  assert.deepStrictEqual(blocks[1], { oldStart: 4, oldCount: 1, newStart: 4, newCount: 2, newLines: ['e2', 'e3'] });
});

test('applying all, none or some blocks', () => {
  const blocks = diffBlocks(before, after);
  assert.strictEqual(applyBlocks(before, blocks, [true, true]), after);
  assert.strictEqual(applyBlocks(before, blocks, [false, false]), before);
  assert.strictEqual(applyBlocks(before, blocks, [false, true]), 'a\nb\nc\nd\ne2\ne3\nf');
});

test('pure insertions and deletions', () => {
  const ins = diffBlocks('a\nb', 'a\nx\nb');
  assert.deepStrictEqual(ins, [{ oldStart: 1, oldCount: 0, newStart: 1, newCount: 1, newLines: ['x'] }]);
  const del = diffBlocks('a\nx\nb', 'a\nb');
  assert.strictEqual(applyBlocks('a\nx\nb', del, [true]), 'a\nb');
  assert.deepStrictEqual(diffBlocks('same', 'same'), []);
});

test('Edit review: old_string must appear exactly once; the offset is its first line', () => {
  const disk = 'one\ntwo\nthree\n';
  const t = reviewTexts('Edit', { file_path: 'x', old_string: 'two\nthree', new_string: 'TWO\nthree' }, disk);
  assert.strictEqual(t.lineOffset, 1);
  assert.strictEqual(t.fullAfter, 'one\nTWO\nthree\n');
  assert.strictEqual(reviewTexts('Edit', { old_string: 'zzz', new_string: 'y' }, disk), null);
  assert.strictEqual(reviewTexts('Edit', { old_string: 'o', new_string: 'y' }, 'o o'), null);
  assert.strictEqual(reviewTexts('Edit', { old_string: 'one', new_string: 'y', replace_all: true }, disk), null);
  assert.strictEqual(reviewTexts('Bash', { command: 'ls' }, disk), null);
});

test('decision: all kept -> original input, none -> deny, some -> updatedInput', () => {
  const input = { file_path: 'f.txt', old_string: before, new_string: after };
  const texts = reviewTexts('Edit', input, `x\n${before}\ny`);
  const blocks = diffBlocks(texts.before, texts.after);
  assert.deepStrictEqual(decision('Edit', input, texts, blocks, [true, true]), { behavior: 'allow', updatedInput: input });
  assert.strictEqual(decision('Edit', input, texts, blocks, [false, false]).behavior, 'deny');
  const some = decision('Edit', input, texts, blocks, [true, false]);
  assert.strictEqual(some.updatedInput.new_string, 'a\nB\nc\nd\ne\nf');
  assert.strictEqual(some.updatedInput.old_string, before);
  assert.deepStrictEqual(some.partial, { kept: 1, total: 2 });
  const w = { file_path: 'n.txt', content: after };
  const wt = reviewTexts('Write', w, before);
  const wb = diffBlocks(wt.before, wt.after);
  assert.strictEqual(decision('Write', w, wt, wb, [false, true]).updatedInput.content, 'a\nb\nc\nd\ne2\ne3\nf');
});

// --- CRLF files: the CLI matches old_string in the LF-normalized text and writes the file's own line endings ---
const { cliEdit } = require('./cli-edit');
const CRLF_DISK = 'one\r\ntwo\r\nthree\r\nfour\r\n';

test('CRLF Edit review: a multi-line LF old_string is found; fullAfter is what the CLI writes', () => {
  const input = { file_path: 'x', old_string: 'two\nthree', new_string: 'TWO\nthree' };
  const t = reviewTexts('Edit', input, CRLF_DISK);
  assert.ok(t);
  assert.strictEqual(t.fullBefore, CRLF_DISK);
  assert.strictEqual(t.fullAfter, cliEdit(CRLF_DISK, input));
  assert.strictEqual(t.fullAfter, 'one\r\nTWO\r\nthree\r\nfour\r\n');
  assert.strictEqual(t.lineOffset, 1);
  assert.strictEqual(t.before, 'two\nthree');
  assert.strictEqual(t.after, 'TWO\nthree');
});

test('CRLF Edit review: a single-line edit', () => {
  const input = { file_path: 'x', old_string: 'three', new_string: 'THREE' };
  const t = reviewTexts('Edit', input, CRLF_DISK);
  assert.strictEqual(t.fullAfter, cliEdit(CRLF_DISK, input));
  assert.strictEqual(t.lineOffset, 2);
  assert.strictEqual(t.fullBefore, CRLF_DISK);
});

test('CRLF Edit review: an old_string that contains CRLF is not found by the CLI -> null', () => {
  assert.strictEqual(reviewTexts('Edit', { old_string: 'two\r\nthree', new_string: 'x' }, CRLF_DISK), null);
});

test('CRLF Edit review: replace_all stays unreviewed by block', () => {
  assert.strictEqual(reviewTexts('Edit', { old_string: 'two', new_string: 'x', replace_all: true }, CRLF_DISK), null);
});

test('CRLF Edit review: uniqueness is judged in the LF-normalized text', () => {
  const disk = 'a\r\nb\r\na\r\nb\r\nc\r\n';
  assert.strictEqual(reviewTexts('Edit', { old_string: 'a\nb', new_string: 'x' }, disk), null);
  assert.ok(reviewTexts('Edit', { old_string: 'b\na\nb\nc', new_string: 'x' }, disk));
});

test('CRLF Edit decision: a partial keep gives the CLI a file with only the kept blocks, in CRLF', () => {
  const disk = 'x\r\n' + before.replace(/\n/g, '\r\n') + '\r\ny\r\n';
  const input = { file_path: 'f.txt', old_string: before, new_string: after };
  const texts = reviewTexts('Edit', input, disk);
  const blocks = diffBlocks(texts.before, texts.after);
  assert.strictEqual(blocks.length, 2);
  const some = decision('Edit', input, texts, blocks, [true, false]);
  assert.strictEqual(some.updatedInput.old_string, before);
  assert.strictEqual(cliEdit(disk, some.updatedInput), 'x\r\na\r\nB\r\nc\r\nd\r\ne\r\nf\r\ny\r\n');
  assert.deepStrictEqual(decision('Edit', input, texts, blocks, [true, true]), { behavior: 'allow', updatedInput: input });
});

test('CRLF Write review: only content changes make blocks; a partial keeps the proposal\'s own line endings', () => {
  const diskCrlf = 'a\r\nb\r\nc';
  const lfInput = { file_path: 'n.txt', content: 'a\nB\nc' };
  const t = reviewTexts('Write', lfInput, diskCrlf);
  assert.strictEqual(t.fullBefore, diskCrlf);
  assert.strictEqual(t.fullAfter, 'a\nB\nc');
  const blocks = diffBlocks(t.before, t.after);
  assert.strictEqual(blocks.length, 1);
  assert.deepStrictEqual(decision('Write', lfInput, t, blocks, [true]), { behavior: 'allow', updatedInput: lfInput });

  const two = { file_path: 'n.txt', content: 'a\nB\nc\nd\nE' };
  const t2 = reviewTexts('Write', two, 'a\r\nb\r\nc\r\nd\r\ne');
  const b2 = diffBlocks(t2.before, t2.after);
  assert.strictEqual(b2.length, 2);
  assert.strictEqual(decision('Write', two, t2, b2, [true, false]).updatedInput.content, 'a\nB\nc\nd\ne');

  const crlfInput = { file_path: 'n.txt', content: 'a\r\nB\r\nc\r\nd\r\nE' };
  const t3 = reviewTexts('Write', crlfInput, 'a\r\nb\r\nc\r\nd\r\ne');
  const b3 = diffBlocks(t3.before, t3.after);
  assert.strictEqual(b3.length, 2);
  assert.strictEqual(decision('Write', crlfInput, t3, b3, [true, false]).updatedInput.content, 'a\r\nB\r\nc\r\nd\r\ne');
});
