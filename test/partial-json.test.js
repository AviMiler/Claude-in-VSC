const test = require('node:test');
const assert = require('node:assert');
const { parsePartialJson } = require('../src/panels/partial-json');

// Hand-derived: what a tool_use input looks like while the model is still writing it.
const cases = [
  ['{"command":"ls -la"}', { command: 'ls -la' }],
  ['{"command":"ls -', { command: 'ls -' }],
  ['{"file_path":"/a/b.js","offset":12,"limit"', { file_path: '/a/b.js', offset: 12 }],
  ['{"file_path":"/a/b.js","old_str', { file_path: '/a/b.js' }],
  ['{"a":"x","b":', { a: 'x' }],
  ['{"todos":[{"content":"one"},{"content":"tw', { todos: [{ content: 'one' }, { content: 'tw' }] }],
  ['{"text":"line\\', { text: 'line' }],
  ['{"ok":tru', {}],
  ['{', {}],
];
for (const [raw, want] of cases) {
  test(`parsePartialJson completes ${JSON.stringify(raw)}`, () => {
    assert.deepStrictEqual(parsePartialJson(raw), want);
  });
}

test('parsePartialJson returns null for text that cannot be an object, and never throws', () => {
  for (const bad of ['', 'nope', '[1,2', '"str', '12', null, undefined, 5, {}]) {
    assert.strictEqual(parsePartialJson(bad), null, String(bad));
  }
});

test('a number that may be cut mid-way is dropped with its key, never closed as-is', () => {
  assert.deepStrictEqual(parsePartialJson('{"a":"x","offset":12'), { a: 'x' });
  assert.deepStrictEqual(parsePartialJson('{"a":1,"b":2.'), { a: 1 });
  assert.deepStrictEqual(parsePartialJson('{"a":1,"b":-'), { a: 1 });
  assert.deepStrictEqual(parsePartialJson('{"a":1,"b":1e'), { a: 1 });
  assert.deepStrictEqual(parsePartialJson('{"limit":50'), {});
  // Numbers that are followed by something are complete.
  assert.deepStrictEqual(parsePartialJson('{"a":12,"b":'), { a: 12 });
  assert.deepStrictEqual(parsePartialJson('{"a":[1,2,3'), { a: [1, 2] });
  assert.deepStrictEqual(parsePartialJson('{"a":12}'), { a: 12 });
});
