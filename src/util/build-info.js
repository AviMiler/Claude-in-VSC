// Reads the build stamp (commit id) that dev/build-vsix.py packs into build-info.json; 'dev' when absent or invalid.
const fs = require('fs');
const path = require('path');

const COMMIT_PATTERN = /^[0-9a-f]{7,40}(-dirty)?$/;

/**
 * @param {string} root extension root folder (context.extensionPath)
 * @param {(file: string, encoding: string) => string} [readFile]
 * @returns {string} the commit id from <root>/build-info.json, or 'dev'. Never throws.
 */
function readBuildId(root, readFile = fs.readFileSync) {
  try {
    const info = JSON.parse(readFile(path.join(root, 'build-info.json'), 'utf8'));
    const commit = info && info.commit;
    return typeof commit === 'string' && COMMIT_PATTERN.test(commit) ? commit : 'dev';
  } catch {
    return 'dev';
  }
}

module.exports = { readBuildId };
