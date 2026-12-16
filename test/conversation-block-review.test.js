// How Conversation.reviewBlocks hands a block-review result to the CLI (R-2): the review's own flags (`partial`,
// `edited`) never reach the permission answer, the card text and log line say what was sent, and the review gets a
// readDisk() that reads the file as it is at that moment.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');

const vscodeStub = { workspace: { workspaceFolders: [{ uri: { fsPath: process.cwd() } }] }, window: {} };
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === 'vscode' ? 'vscode-stub' : resolve.call(this, request, ...rest);
};
require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };
const { Conversation } = require('../src/panels/conversation');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2-conv-'));
const FILE = path.join(dir, 'a.js');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

// A conversation with one pending Write request whose block review settles with `result`.
function setup(result) {
  const logs = [];
  const posts = [];
  const answers = [];
  const reviewed = [];
  const services = {
    logger: { info: (...a) => logs.push(a), warn() {}, debug() {} },
    settings: { get: () => ({}), onDidChange: () => ({ dispose() {} }) },
    registry: { findBySession: () => null },
    blockReview: { review: async (args) => { reviewed.push(args); return result; } },
  };
  const webview = { onDidReceiveMessage: () => ({ dispose() {} }), postMessage() {} };
  const c = new Conversation({ webview, services });
  c.pending.set('r1', { req: { tool_name: 'Write', input: { file_path: FILE, content: 'new' } } });
  c.autosave = async () => {};
  c.post = (m) => posts.push(m);
  c.answerPermission = (a) => answers.push(a);
  return { c, logs, posts, answers, reviewed };
}

test('an edited result is sent without the review flags, and the card says the user\'s version was approved', async () => {
  const sent = { behavior: 'allow', updatedInput: { file_path: FILE, content: 'mine' }, edited: true };
  const { c, logs, posts, answers } = setup(sent);
  await c.reviewBlocks('r1');
  assert.deepStrictEqual(answers, [{ requestId: 'r1', behavior: 'allow', updatedInput: { file_path: FILE, content: 'mine' } }]);
  assert.deepStrictEqual(posts, [{ type: 'permissionResolved', requestId: 'r1', text: '✓ אושרה הגרסה שלך', ok: true }]);
  assert.ok(logs.some((l) => l[0] === 'permission' && l[1] === 'block review r1: edited'));
});

test('a partial result keeps its block count in the card and the log, and is sent without the flag', async () => {
  const { c, logs, posts, answers } = setup({ behavior: 'allow', updatedInput: { content: 'x' }, partial: { kept: 2, total: 3 } });
  await c.reviewBlocks('r1');
  assert.strictEqual(answers[0].partial, undefined);
  assert.strictEqual(posts[0].text, '✓ אושרו 2 מתוך 3 בלוקים');
  assert.ok(logs.some((l) => l[1] === 'block review r1: 2/3 blocks'));
});

test('a deny from the review is sent as a deny', async () => {
  const { c, posts, answers } = setup({ behavior: 'deny', message: 'no' });
  await c.reviewBlocks('r1');
  assert.deepStrictEqual(answers, [{ requestId: 'r1', behavior: 'deny', message: 'no' }]);
  assert.strictEqual(posts[0].ok, false);
});

test('the review gets the file text now as readDisk(), and an empty text when the file is missing', async () => {
  fs.writeFileSync(FILE, 'first');
  const { c, reviewed } = setup(null);
  await c.reviewBlocks('r1');
  assert.strictEqual(reviewed[0].fileText, 'first');
  fs.writeFileSync(FILE, 'second');
  assert.strictEqual(reviewed[0].readDisk(), 'second');
  fs.rmSync(FILE);
  assert.strictEqual(reviewed[0].readDisk(), '');
});

test('a user version edited back to the file content: the card says nothing was written, the flag is not sent', async () => {
  const { c, logs, posts, answers } = setup({ behavior: 'deny', message: 'back', backToDisk: true });
  await c.reviewBlocks('r1');
  assert.deepStrictEqual(answers, [{ requestId: 'r1', behavior: 'deny', message: 'back' }]);
  assert.deepStrictEqual(posts, [{ type: 'permissionResolved', requestId: 'r1', text: '✕ הגרסה שלך זהה לקובץ, לא נכתב דבר', ok: false }]);
  assert.ok(logs.some((l) => l[1] === 'block review r1: edited back to the file'));
});

test('readDisk() turns only a missing file into an empty text; any other read error is thrown', async () => {
  fs.writeFileSync(FILE, 'first');
  const { c, reviewed } = setup(null);
  await c.reviewBlocks('r1');
  fs.rmSync(FILE);
  assert.strictEqual(reviewed[0].readDisk(), '');
  fs.mkdirSync(FILE); // reading a directory fails with EISDIR, not ENOENT
  assert.throws(() => reviewed[0].readDisk(), { code: 'EISDIR' });
  fs.rmSync(FILE, { recursive: true });
});
