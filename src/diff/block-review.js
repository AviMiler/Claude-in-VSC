// Per-block approval of an Edit/Write permission request (package F, R-1): opens the shared diff view
// (diff-view.js) and shows always-visible accept/reject buttons per block: comment threads on the proposed
// side (block-comments.js), accept-all/reject-all in the editor title, accept/reject-at-cursor commands, and
// CodeLens for users with `diffEditor.codeLens` on. Blocks start pending; the decision goes back to the CLI as
// the permission answer, with `updatedInput` holding only the kept blocks (blocks.js), when the last block is
// decided. R-2: the proposed side is editable (edit-doc.js); the first edit puts the review in "edited" mode
// (threads hidden, only "approve my version" / reject all / cancel) and the answer is the user's version
// (user-edit.js). The edited tab is saved quietly so it never prompts on close. Nothing is written to disk by us.
const vscode = require('vscode');
const nodePath = require('path');
const { EDIT_SCHEME } = require('./edit-doc');
const blocks = require('./blocks');
const userEdit = require('./user-edit');
const { createBlockState, shouldShowThreads } = require('./block-state');
const { createBlockComments, STATE_LABEL } = require('./block-comments');

const PREFIX = 'claude-local.blockReview.';
const CONTEXT_KEY = 'claude-local:blockReviewActive'; // true while the active tab is a review diff
const EDITED_KEY = 'claude-local:blockReviewEdited'; // true while the active tab is a review the user edited
const SAVE_COMMAND = 'workbench.action.files.saveWithoutFormatting';
const SAVE_DELAY_MS = 250; // quiet period after the last edit before the review document is saved
const EDITED_MESSAGE = 'הסקירה במצב עריכה, ולכן אי אפשר לאשר או לדחות בלוקים בנפרד. אפשר לאשר את הגרסה שלך, לדחות הכול או לבטל את הסקירה (בטלו את העריכה כדי לחזור לבלוקים).';
const NOT_EDITED_MESSAGE = 'לא נעשתה עריכה בגרסה המוצעת, ולכן אין גרסה משלך לאשר. אפשר לערוך את הצד הימני, או לאשר ולדחות בלוקים.';
const READ_FAILED_MESSAGE = 'לא ניתן לקרוא את הקובץ או את הגרסה שלך, ולכן דבר לא נשלח והסקירה נשארת פתוחה';
const DISK_CHANGED_MESSAGE = 'הקובץ השתנה בדיסק מאז שהסקירה נפתחה, ולכן הגרסה שלך לא נשלחה. אפשר לבטל את הסקירה ולענות מהכרטיס, או לדחות הכול.';
const TOO_MANY_MESSAGE = 'יש יותר מ-100 שינויים, ולכן לא מוצגים כפתורי אישור ודחייה לכל שינוי. השתמשו בכפתורי כותרת העורך או בפקודות "אישור/דחיית השינוי שבמיקום הסמן".';
const STATE_ICON = { pending: '$(circle-outline)', accepted: '$(pass-filled)', rejected: '$(circle-slash)' };

// diffView: {show, editDocs} from diff-view.js.
function createBlockReview(diffView) {
  const reviews = new Map(); // right-document path -> review
  const leftToRight = new Map(); // left-document path -> right-document path
  const changed = new vscode.EventEmitter();
  const comments = createBlockComments();
  const opening = new Set(); // reviews whose diff tab is still opening: {key, cancelled}
  let seq = 0;

  const byId = (id) => [...reviews.values()].find((r) => r.id === id);
  const reviewAt = (path) => reviews.get(path) || reviews.get(leftToRight.get(path));
  const isDiffTab = (tab) => tab.input instanceof vscode.TabInputTextDiff;
  function activeReview() {
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    return tab && isDiffTab(tab) ? reviews.get(tab.input.modified.path) : undefined;
  }
  // The review a command is meant for: a review id, a document Uri (editor title), or the active tab.
  function resolveReview(arg) {
    if (typeof arg === 'number') return byId(arg);
    if (arg && typeof arg.path === 'string') return reviewAt(arg.path);
    return activeReview();
  }
  const sameUri = (a, b) => a.scheme === b.scheme && a.path === b.path;
  // `/diff` tabs use the same scheme, so the title buttons key off this, not off the scheme alone.
  function updateContext() {
    const r = activeReview();
    vscode.commands.executeCommand('setContext', CONTEXT_KEY, Boolean(r));
    return vscode.commands.executeCommand('setContext', EDITED_KEY, Boolean(r && r.edited));
  }
  // The user's text: the open document (it holds unsaved edits), else the in-memory file; throws when neither exists.
  function readUserText(r) {
    const doc = vscode.workspace.textDocuments.find((d) => sameUri(d.uri, r.rightUri));
    if (doc) return doc.getText();
    const saved = diffView.editDocs.read(r.rightUri);
    if (saved === undefined) throw new Error('the review document is not available');
    return saved;
  }
  const openDocument = (r) => vscode.workspace.textDocuments.find((d) => sameUri(d.uri, r.rightUri));
  // An unsaved review document is saved before its tab is closed, so closing never asks "save?".
  async function saveIfDirty(r) {
    const doc = openDocument(r);
    if (!doc || !doc.isDirty) return;
    try {
      await doc.save();
    } catch {
      // the tab may then ask on close; nothing more to do
    }
  }
  // Saves the review document 250 ms after its last change, only while it is the active editor, so the tab is
  // never dirty (no "save?" prompt on close). Nothing else is ever saved.
  // A save skipped because the document was not the active editor is retried when it becomes active again.
  function scheduleSave(r) {
    clearTimeout(r.saveTimer);
    r.saveSkipped = false;
    r.saveTimer = setTimeout(() => {
      r.saveTimer = undefined;
      if (reviews.get(r.path) !== r) return;
      const editor = vscode.window.activeTextEditor;
      if (!editor || !sameUri(editor.document.uri, r.rightUri)) {
        r.saveSkipped = true;
        return;
      }
      try {
        Promise.resolve(vscode.commands.executeCommand(SAVE_COMMAND)).catch(() => {});
      } catch {
        // a failing save only leaves the tab dirty; finish() saves it before closing
      }
    }, SAVE_DELAY_MS);
  }
  function resumeSave(editor) {
    const r = editor && reviews.get(editor.document.uri.path);
    if (r && r.saveSkipped && sameUri(editor.document.uri, r.rightUri) && editor.document.isDirty) scheduleSave(r);
  }
  function notifyEdited() {
    vscode.window.showInformationMessage(EDITED_MESSAGE);
    return undefined;
  }

  // Ends the review: the promise of review() settles with `result` (the tab is left to the caller). It
  // settles before the UI cleanup, so a failing cleanup cannot leave the permission card waiting.
  function end(r, result) {
    clearTimeout(r.saveTimer);
    reviews.delete(r.path);
    leftToRight.delete(r.leftPath);
    r.resolve(result);
    try {
      try {
        comments.hide(r);
      } finally {
        diffView.editDocs.remove(r.rightUri);
      }
    } finally {
      changed.fire();
      updateContext();
    }
  }
  async function closeTab(r) {
    const open = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => isDiffTab(t) && t.input.modified.path === r.path);
    for (const tab of open) await vscode.window.tabGroups.close(tab);
  }
  // result: returns what the review settles with, null to cancel it. The tab is closed either way.
  async function finish(r, result) {
    if (r.finishing) return;
    r.finishing = true;
    await saveIfDirty(r);
    try {
      end(r, result());
    } finally {
      await closeTab(r);
    }
  }
  const decided = (r) => () => blocks.decision(r.tool, r.input, r.texts, r.blocks, r.state.accepted()); // every block decided
  const rejectedAll = (r) => () => blocks.decision(r.tool, r.input, r.texts, r.blocks, r.blocks.map(() => false));
  const cancelled = () => null;
  function decideBlock(r, k, accept) {
    if (r.edited) return notifyEdited();
    if (!r.state.decide(k, accept)) return undefined;
    if (r.state.isComplete()) return finish(r, decided(r));
    comments.refresh(r);
    changed.fire();
    return undefined;
  }
  function decideRest(r, accept) {
    r.state.decideRest(accept);
    return finish(r, decided(r));
  }
  // "Approve my version": the answer is the user's text; refused (with a warning) when the file changed on disk.
  function acceptMine(r) {
    if (!r.edited) {
      vscode.window.showInformationMessage(NOT_EDITED_MESSAGE);
      return undefined;
    }
    let answer;
    try {
      answer = userEdit.userVersionDecision({
        tool: r.tool,
        input: r.input,
        openedDisk: r.fileText,
        diskNow: r.readDisk(),
        proposal: r.texts.fullAfter,
        userText: readUserText(r),
      });
    } catch (err) {
      vscode.window.showErrorMessage(`${READ_FAILED_MESSAGE}: ${err.message}`);
      return undefined;
    }
    if (answer.kind === 'diskChanged') {
      vscode.window.showWarningMessage(DISK_CHANGED_MESSAGE);
      return undefined;
    }
    return finish(r, () => answer);
  }
  // The first edit (the text differs from the proposal) hides the block threads; undoing back brings them
  // back with the block states they had.
  function onTextChange(e) {
    const r = reviews.get(e.document.uri.path);
    if (!r || !sameUri(e.document.uri, r.rightUri)) return;
    scheduleSave(r);
    const edited = userEdit.isEdited(e.document.getText(), r.texts.fullAfter);
    if (edited === r.edited) return;
    r.edited = edited;
    try {
      if (edited) comments.hide(r);
      else comments.show(r);
    } finally {
      changed.fire();
      updateContext();
    }
  }
  function decideThread(thread, accept) {
    const ref = comments.refOf(thread);
    const r = ref && byId(ref.id);
    return r ? decideBlock(r, ref.k, accept) : undefined;
  }
  // The block under the cursor, in the proposed or the original document of a review.
  function decideAtCursor(accept) {
    const editor = vscode.window.activeTextEditor;
    const r = editor && reviewAt(editor.document.uri.path);
    if (r && r.edited) return notifyEdited();
    const side = r && editor.document.uri.path === r.path ? 'right' : 'left';
    const k = r ? r.state.blockAtLine(side, editor.selection.active.line) : -1;
    if (k < 0) {
      vscode.window.showInformationMessage('הסמן אינו על שינוי');
      return undefined;
    }
    return decideBlock(r, k, accept);
  }
  const onReview = (fn) => (arg) => {
    const r = resolveReview(arg);
    return r ? fn(r) : undefined;
  };

  const handlers = {
    decide: (id, k, accept) => { const r = byId(id); return r ? decideBlock(r, k, accept) : undefined; },
    acceptThread: (thread) => decideThread(thread, true),
    rejectThread: (thread) => decideThread(thread, false),
    acceptAll: onReview((r) => (r.edited ? notifyEdited() : decideRest(r, true))),
    // Edited mode: the blocks no longer describe the text, so reject all denies whatever was decided before.
    rejectAll: onReview((r) => (r.edited ? finish(r, rejectedAll(r)) : decideRest(r, false))),
    acceptMine: onReview(acceptMine),
    cancel: onReview((r) => finish(r, cancelled)),
    acceptAtCursor: () => decideAtCursor(true),
    rejectAtCursor: () => decideAtCursor(false),
  };
  const commands = Object.entries(handlers).map(([name, fn]) => vscode.commands.registerCommand(PREFIX + name, fn));

  // VS Code hides CodeLens in diff editors unless `diffEditor.codeLens` is on (default off); we do not change
  // the user's settings, so for everyone else the threads and title buttons are the way to decide.
  const lensProvider = vscode.languages.registerCodeLensProvider({ scheme: EDIT_SCHEME }, {
    onDidChangeCodeLenses: changed.event,
    provideCodeLenses(doc) {
      const r = reviews.get(doc.uri.path);
      if (!r) return [];
      const top = new vscode.Range(0, 0, 0, 0);
      const lens = (range, title, command, args) => new vscode.CodeLens(range, { title, command, arguments: args });
      const cancel = lens(top, '$(close) ביטול סקירה', `${PREFIX}cancel`, [r.id]);
      if (r.edited) {
        return [
          lens(top, '$(check) אשר את הגרסה שלי', `${PREFIX}acceptMine`, [r.id]),
          lens(top, '$(close-all) דחה הכול', `${PREFIX}rejectAll`, [r.id]),
          cancel,
        ];
      }
      const lenses = [
        lens(top, '$(check-all) אישור הנותרים ושליחה', `${PREFIX}acceptAll`, [r.id]),
        lens(top, '$(close-all) דחיית הנותרים ושליחה', `${PREFIX}rejectAll`, [r.id]),
        cancel,
      ];
      const states = r.state.states();
      r.blocks.forEach((_, k) => {
        const line = r.state.lineRange(k).start;
        const range = new vscode.Range(line, 0, line, 0);
        lenses.push(lens(range, `${STATE_ICON[states[k]]} בלוק ${k + 1}/${r.blocks.length}: ${STATE_LABEL[states[k]]}`, '', []));
        lenses.push(lens(range, '$(check) אישור', `${PREFIX}decide`, [r.id, k, true]));
        lenses.push(lens(range, '$(close) דחייה', `${PREFIX}decide`, [r.id, k, false]));
      });
      return lenses;
    },
  });
  // The user closing a review tab by hand ends the review (null: the permission card stays open). Moving a
  // tab to another group reports closed + opened, so the review ends only when no tab of it remains.
  const hasOpenTab = (r) => vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => isDiffTab(t) && t.input.modified.path === r.path));
  const tabWatch = vscode.window.tabGroups.onDidChangeTabs((e) => {
    for (const tab of e.closed) {
      const r = isDiffTab(tab) ? reviews.get(tab.input.modified.path) : undefined;
      if (r && !hasOpenTab(r)) end(r, null);
    }
    updateContext();
  });
  const editorWatch = vscode.window.onDidChangeActiveTextEditor((editor) => {
    resumeSave(editor);
    updateContext();
  });
  const docWatch = vscode.workspace.onDidChangeTextDocument(onTextChange);

  return {
    // Resolves to {behavior, updatedInput|message, partial?, edited?}, or null when the user cancelled the
    // review or closed its tab (the card stays open). Returns null at once when the call cannot be
    // reviewed by block. `key` names the permission request, for cancel(); fileText: the file on disk when
    // the review opens; readDisk(): the file on disk now ('' when missing), checked before "approve my version".
    async review({ key, tool, input, fileText, filePath, readDisk = () => fileText }) {
      const texts = blocks.reviewTexts(tool, input, fileText);
      if (!texts) return null;
      const list = blocks.diffBlocks(texts.before, texts.after);
      if (!list.length) return null;
      seq += 1;
      const id = seq;
      // A cancel(key) or dispose() that arrives while the diff is still opening marks this entry.
      const starting = { key, cancelled: false };
      opening.add(starting);
      let uris;
      try {
        uris = await diffView.show({ left: texts.fullBefore, right: texts.fullAfter, filePath, title: `${nodePath.basename(filePath)} (סקירה לפי בלוקים)`, editable: true });
      } finally {
        opening.delete(starting);
      }
      if (starting.cancelled) return null; // the tab stays open, as with cancel(key) on a running review
      const { leftUri, rightUri } = uris;
      if (!shouldShowThreads(list.length)) vscode.window.showInformationMessage(TOO_MANY_MESSAGE);
      return new Promise((resolve) => {
        const state = createBlockState(list, texts.lineOffset, texts.fullAfter.split('\n').length);
        const r = { id, key, path: rightUri.path, leftPath: leftUri.path, rightUri, tool, input, texts, blocks: list, state, resolve, fileText, readDisk, edited: false, saveTimer: undefined };
        reviews.set(r.path, r);
        leftToRight.set(r.leftPath, r.path);
        comments.show(r);
        updateContext();
        changed.fire();
      });
    },
    // The permission was answered or cancelled elsewhere: drop its open review (the tab stays open).
    cancel(key) {
      for (const s of opening) if (s.key === key) s.cancelled = true;
      for (const r of [...reviews.values()]) if (r.key === key) end(r, null);
    },
    dispose() {
      for (const s of opening) s.cancelled = true;
      for (const r of [...reviews.values()]) end(r, null);
      [lensProvider, tabWatch, editorWatch, docWatch, comments, changed, ...commands].forEach((d) => d.dispose());
    },
  };
}

module.exports = { createBlockReview };
