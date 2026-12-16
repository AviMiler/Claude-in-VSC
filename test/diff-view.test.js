// The shared diff view (diff-view.js) against a stubbed `vscode`: `/diff` keeps two read-only documents; with
// `editable` the right one comes from the in-memory edit file system and can be changed and saved (R-2).
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

const providers = {}; // scheme -> text content provider
const fileSystems = {}; // scheme -> file system provider
const opened = []; // vscode.diff calls: [left, right, title, options]
class EventEmitter {
  constructor() { this.event = () => ({ dispose() {} }); }
  fire() {}
  dispose() {}
}
const vscodeStub = {
  EventEmitter,
  FileType: { File: 1, Directory: 2 },
  FileChangeType: { Changed: 1 },
  FileSystemError: { FileNotFound: (u) => new Error(`nf ${u.path}`), FileExists: (u) => new Error(`ex ${u.path}`) },
  Uri: { from: (c) => ({ ...c, toString: () => `${c.scheme}:${c.path}` }) },
  commands: { executeCommand: async (id, ...args) => { if (id === 'vscode.diff') opened.push(args); } },
  workspace: {
    registerTextDocumentContentProvider: (scheme, p) => { providers[scheme] = p; return { dispose() {} }; },
    registerFileSystemProvider: (scheme, p) => { fileSystems[scheme] = p; return { dispose() {} }; },
  },
};
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === 'vscode' ? 'vscode-stub' : resolveFilename.call(this, request, ...rest);
};
require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };
const { createDiffView } = require('../src/diff/diff-view');

test('show without editable: both documents are read-only virtual documents of the diff scheme', async () => {
  const view = createDiffView();
  const { leftUri, rightUri } = await view.show({ left: 'old', right: 'new', filePath: '/p/a.js', title: 'T' });
  assert.strictEqual(leftUri.scheme, 'claude-local-diff');
  assert.strictEqual(rightUri.scheme, 'claude-local-diff');
  assert.strictEqual(providers['claude-local-diff'].provideTextDocumentContent(rightUri), 'new');
  assert.strictEqual(providers['claude-local-diff'].provideTextDocumentContent(leftUri), 'old');
  assert.deepStrictEqual(opened[opened.length - 1].slice(0, 3), [leftUri, rightUri, 'T']);
});

test('show with editable: the right document is writable, the left stays read-only; the diff opens on both', async () => {
  const view = createDiffView();
  const { leftUri, rightUri } = await view.show({ left: 'old', right: 'new', filePath: '/p/a.js', title: 'T', editable: true });
  assert.strictEqual(leftUri.scheme, 'claude-local-diff');
  assert.strictEqual(rightUri.scheme, 'claude-local-edit');
  assert.ok(rightUri.path.endsWith('/a.js'));
  assert.strictEqual(providers['claude-local-diff'].provideTextDocumentContent(leftUri), 'old');
  assert.strictEqual(view.editDocs.read(rightUri), 'new');
  assert.strictEqual(Buffer.from(fileSystems['claude-local-edit'].readFile(rightUri)).toString('utf8'), 'new');
  assert.deepStrictEqual(opened[opened.length - 1].slice(0, 3), [leftUri, rightUri, 'T']);
});
