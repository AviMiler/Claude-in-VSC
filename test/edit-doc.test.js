// The in-memory file system behind the editable side of the review diff (R-2), against a stubbed `vscode`:
// the editor reads and saves through the provider, nothing else keeps the text, and removing an entry forgets it.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

const registrations = []; // {scheme, provider, options, disposed}
class EventEmitter {
  constructor() { this.handlers = []; this.event = (h) => { this.handlers.push(h); return { dispose() {} }; }; }
  fire(e) { this.handlers.forEach((h) => h(e)); }
  dispose() { this.disposed = true; }
}
const fsError = (code) => (uri) => Object.assign(new Error(`${code}: ${uri.path}`), { code });
const vscodeStub = {
  EventEmitter,
  FileType: { Unknown: 0, File: 1, Directory: 2 },
  FileChangeType: { Changed: 1, Created: 2, Deleted: 3 },
  FileSystemError: { FileNotFound: fsError('FileNotFound'), FileExists: fsError('FileExists') },
  Uri: { from: (c) => ({ ...c, toString: () => `${c.scheme}:${c.path}` }) },
  workspace: {
    registerFileSystemProvider(scheme, provider, options) {
      const reg = { scheme, provider, options, disposed: false, dispose() { reg.disposed = true; } };
      registrations.push(reg);
      return reg;
    },
  },
};
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === 'vscode' ? 'vscode-stub' : resolveFilename.call(this, request, ...rest);
};
require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };
const { createEditDocs, EDIT_SCHEME } = require('../src/diff/edit-doc');

const fresh = () => {
  const docs = createEditDocs();
  const reg = registrations[registrations.length - 1];
  return { docs, provider: reg.provider, reg };
};
const text = (bytes) => Buffer.from(bytes).toString('utf8');

test('registers its scheme as a case-sensitive file system', () => {
  const { reg } = fresh();
  assert.strictEqual(reg.scheme, 'claude-local-edit');
  assert.strictEqual(EDIT_SCHEME, 'claude-local-edit');
  assert.strictEqual(reg.options.isCaseSensitive, true);
});

test('create gives each text its own uri that keeps the file name; read returns the text', () => {
  const { docs } = fresh();
  const a = docs.create('app.js', 'one');
  const b = docs.create('app.js', 'two');
  assert.strictEqual(a.scheme, 'claude-local-edit');
  assert.ok(a.path.endsWith('/app.js'));
  assert.notStrictEqual(a.path, b.path);
  assert.strictEqual(docs.read(a), 'one');
  assert.strictEqual(docs.read(b), 'two');
});

test('the editor reads the text and its byte size through the provider (multi-byte text included)', () => {
  const { docs, provider } = fresh();
  const uri = docs.create('a.txt', 'שלום');
  assert.strictEqual(text(provider.readFile(uri)), 'שלום');
  const stat = provider.stat(uri);
  assert.strictEqual(stat.type, vscodeStub.FileType.File);
  assert.strictEqual(stat.size, 8);
});

test('a save through the provider replaces the text, bumps the mtime and announces the change', () => {
  const { docs, provider } = fresh();
  const uri = docs.create('a.txt', 'old');
  const before = provider.stat(uri);
  const events = [];
  provider.onDidChangeFile((e) => events.push(...e));
  provider.writeFile(uri, Buffer.from('new text'), { create: false, overwrite: true });
  assert.strictEqual(docs.read(uri), 'new text');
  assert.strictEqual(provider.stat(uri).size, 8);
  assert.ok(provider.stat(uri).mtime > before.mtime);
  assert.deepStrictEqual(events.map((e) => [e.type, e.uri.path]), [[vscodeStub.FileChangeType.Changed, uri.path]]);
});

test('writing to an unknown uri without create fails; with create it makes the entry', () => {
  const { docs, provider } = fresh();
  const ghost = vscodeStub.Uri.from({ scheme: 'claude-local-edit', path: '/99/after/x.txt' });
  assert.throws(() => provider.writeFile(ghost, Buffer.from('x'), { create: false, overwrite: true }), { code: 'FileNotFound' });
  provider.writeFile(ghost, Buffer.from('x'), { create: true, overwrite: true });
  assert.strictEqual(docs.read(ghost), 'x');
});

test('create without overwrite fails when the entry already exists', () => {
  const { docs, provider } = fresh();
  const uri = docs.create('a.txt', 'one');
  assert.throws(() => provider.writeFile(uri, Buffer.from('x'), { create: true, overwrite: false }), { code: 'FileExists' });
  assert.strictEqual(docs.read(uri), 'one');
});

test('remove forgets the entry: read is undefined and the editor finds no file', () => {
  const { docs, provider } = fresh();
  const uri = docs.create('a.txt', 'one');
  docs.remove(uri);
  assert.strictEqual(docs.read(uri), undefined);
  assert.throws(() => provider.stat(uri), { code: 'FileNotFound' });
  assert.throws(() => provider.readFile(uri), { code: 'FileNotFound' });
});

test('the folders above a file stat as directories and list their children', () => {
  const { docs, provider } = fresh();
  const uri = docs.create('a.txt', 'one');
  const dir = vscodeStub.Uri.from({ scheme: 'claude-local-edit', path: uri.path.slice(0, uri.path.lastIndexOf('/')) });
  assert.strictEqual(provider.stat(dir).type, vscodeStub.FileType.Directory);
  assert.deepStrictEqual(provider.readDirectory(dir), [['a.txt', vscodeStub.FileType.File]]);
  assert.strictEqual(provider.stat(vscodeStub.Uri.from({ scheme: 'claude-local-edit', path: '/' })).type, vscodeStub.FileType.Directory);
});

test('delete through the provider removes the entry; rename moves it', () => {
  const { docs, provider } = fresh();
  const a = docs.create('a.txt', 'one');
  const moved = vscodeStub.Uri.from({ scheme: 'claude-local-edit', path: '/7/after/b.txt' });
  provider.rename(a, moved, { overwrite: true });
  assert.strictEqual(docs.read(a), undefined);
  assert.strictEqual(docs.read(moved), 'one');
  provider.delete(moved, { recursive: false });
  assert.strictEqual(docs.read(moved), undefined);
});

test('dispose unregisters the provider and forgets every entry', () => {
  const { docs, reg } = fresh();
  const uri = docs.create('a.txt', 'one');
  docs.dispose();
  assert.strictEqual(reg.disposed, true);
  assert.strictEqual(docs.read(uri), undefined);
});
