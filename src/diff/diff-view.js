// Shared diff view: shows two texts side by side in VS Code's diff editor, as read-only virtual documents,
// except that per-block review (R-2) asks for an editable right side kept in memory (edit-doc.js). Nothing
// is written to disk. Built once for `/diff`; package F (per-block approval) reuses `show`.
const vscode = require('vscode');
const nodePath = require('path');
const { createEditDocs } = require('./edit-doc');

const SCHEME = 'claude-local-diff';

function createDiffView() {
  const docs = new Map(); // uri path -> text
  const editDocs = createEditDocs();
  const emitter = new vscode.EventEmitter();
  let counter = 0;
  const registration = vscode.workspace.registerTextDocumentContentProvider(SCHEME, {
    onDidChange: emitter.event,
    provideTextDocumentContent: (uri) => docs.get(uri.path) || '',
  });

  // The file name keeps its extension so the editor picks the right language colouring.
  function virtualUri(side, fileName, text) {
    const uri = vscode.Uri.from({ scheme: SCHEME, path: `/${counter}/${side}/${fileName}` });
    docs.set(uri.path, text);
    return uri;
  }

  return {
    // The in-memory files behind editable right sides (block review reads the user's text and removes them).
    editDocs,
    // left/right: the texts; filePath: names the documents; title: the editor tab title; editable: the right
    // document is a writable in-memory file (R-2) instead of a read-only virtual one.
    // Returns both URIs (per-block review puts its CodeLens on the right one).
    async show({ left, right, filePath, title, editable = false }) {
      counter += 1;
      const fileName = nodePath.basename(filePath || 'קובץ.txt');
      const leftUri = virtualUri('before', fileName, String(left || ''));
      const rightUri = editable ? editDocs.create(fileName, String(right || '')) : virtualUri('after', fileName, String(right || ''));
      await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title || `${fileName} (לפני ↔ אחרי)`, { preview: false });
      return { leftUri, rightUri };
    },
    dispose() {
      registration.dispose();
      editDocs.dispose();
      emitter.dispose();
      docs.clear();
    },
  };
}

module.exports = { createDiffView, SCHEME };
