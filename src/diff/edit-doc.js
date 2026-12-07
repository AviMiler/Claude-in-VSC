// In-memory file system (scheme `claude-local-edit`) for the editable proposed side of the review diff (R-2):
// the editor opens, edits and saves these documents through the provider; nothing is written to disk.
const vscode = require('vscode');

const EDIT_SCHEME = 'claude-local-edit';

// Returns {create(fileName, text) -> Uri, read(uri) -> string | undefined, remove(uri), dispose()}.
function createEditDocs() {
  const files = new Map(); // uri path -> {bytes: Buffer, ctime, mtime}
  const emitter = new vscode.EventEmitter();
  let counter = 0;
  let clock = 0;
  const tick = () => { clock = Math.max(Date.now(), clock + 1); return clock; };

  const entry = (uri) => {
    const f = files.get(uri.path);
    if (!f) throw vscode.FileSystemError.FileNotFound(uri);
    return f;
  };
  const dirPrefix = (path) => (path.endsWith('/') ? path : `${path}/`);
  const isDirectory = (path) => path === '/' || [...files.keys()].some((p) => p.startsWith(dirPrefix(path)));

  const provider = {
    onDidChangeFile: emitter.event,
    watch: () => ({ dispose() {} }),
    stat(uri) {
      if (files.has(uri.path)) {
        const f = files.get(uri.path);
        return { type: vscode.FileType.File, ctime: f.ctime, mtime: f.mtime, size: f.bytes.length };
      }
      if (isDirectory(uri.path)) return { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 };
      throw vscode.FileSystemError.FileNotFound(uri);
    },
    readFile: (uri) => new Uint8Array(entry(uri).bytes),
    writeFile(uri, content, options) {
      const f = files.get(uri.path);
      if (!f && !options.create) throw vscode.FileSystemError.FileNotFound(uri);
      if (f && options.create && !options.overwrite) throw vscode.FileSystemError.FileExists(uri);
      const now = tick();
      files.set(uri.path, { bytes: Buffer.from(content), ctime: f ? f.ctime : now, mtime: now });
      emitter.fire([{ type: vscode.FileChangeType.Changed, uri }]);
    },
    readDirectory(uri) {
      const prefix = dirPrefix(uri.path);
      const children = new Map();
      for (const path of files.keys()) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const name = rest.split('/')[0];
        children.set(name, rest.includes('/') ? vscode.FileType.Directory : vscode.FileType.File);
      }
      return [...children];
    },
    createDirectory: () => {}, // folders exist only as the path of a file
    delete(uri) {
      files.delete(uri.path);
    },
    rename(from, to) {
      files.set(to.path, entry(from));
      files.delete(from.path);
    },
  };
  const registration = vscode.workspace.registerFileSystemProvider(EDIT_SCHEME, provider, { isCaseSensitive: true });

  return {
    // The file name keeps its extension so the editor picks the right language colouring.
    create(fileName, text) {
      counter += 1;
      const uri = vscode.Uri.from({ scheme: EDIT_SCHEME, path: `/${counter}/after/${fileName}` });
      const now = tick();
      files.set(uri.path, { bytes: Buffer.from(String(text || ''), 'utf8'), ctime: now, mtime: now });
      return uri;
    },
    read: (uri) => (files.has(uri.path) ? files.get(uri.path).bytes.toString('utf8') : undefined),
    remove(uri) {
      files.delete(uri.path);
    },
    dispose() {
      registration.dispose();
      emitter.dispose();
      files.clear();
    },
  };
}

module.exports = { createEditDocs, EDIT_SCHEME };
