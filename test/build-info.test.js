const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readBuildId } = require('../src/util/build-info');

const reading = (text) => () => text;

test('a valid commit id is returned', () => {
  assert.equal(readBuildId('/x', reading('{"commit":"b49182a"}')), 'b49182a');
});

test('a -dirty commit id is returned', () => {
  assert.equal(readBuildId('/x', reading('{"commit":"b49182a-dirty","built":"2026-01-01T00:00:00Z"}')), 'b49182a-dirty');
});

test('a missing file gives dev', () => {
  const missing = () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); };
  assert.equal(readBuildId('/x', missing), 'dev');
});

test('bad JSON gives dev', () => {
  assert.equal(readBuildId('/x', reading('{not json')), 'dev');
});

test('wrong shapes and patterns give dev', () => {
  for (const text of ['null', '[]', '"abc1234"', '{}', '{"commit":1234567}', '{"commit":"abc 1234"}',
    '{"commit":"sk-abcdefgh12345"}', '{"commit":"abc12"}', '{"commit":"ABCDEF1"}', '{"commit":"abc1234-dirty-x"}']) {
    assert.equal(readBuildId('/x', reading(text)), 'dev', text);
  }
});

test('reads the real file from a folder, and gives dev without it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-info-'));
  try {
    assert.equal(readBuildId(dir), 'dev');
    fs.writeFileSync(path.join(dir, 'build-info.json'), '{"commit":"0123abc-dirty"}');
    assert.equal(readBuildId(dir), '0123abc-dirty');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('.vscodeignore does not exclude build-info.json', () => {
  const lines = fs.readFileSync(path.join(__dirname, '..', '.vscodeignore'), 'utf8').split(/\r?\n/);
  assert.ok(!lines.some((l) => /build-info/.test(l)));
});
