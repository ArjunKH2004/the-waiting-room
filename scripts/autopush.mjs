// Watches repository for changes and automatically commits & pushes to origin main.
import { watch } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

const DEBOUNCE_MS = 5000;
const IGNORED_PREFIXES = [
  '.git',
  'node_modules',
  'data',
  'client/dist',
  'client\\dist',
  '.env',
];

const IGNORED_EXTENSIONS = ['.log', '.tmp', '.lock'];

function isIgnored(filename) {
  if (!filename) return true;
  const normalized = filename.replace(/\\/g, '/');
  for (const prefix of IGNORED_PREFIXES) {
    if (normalized === prefix || normalized.startsWith(prefix + '/')) {
      return true;
    }
  }
  for (const ext of IGNORED_EXTENSIONS) {
    if (normalized.endsWith(ext)) return true;
  }
  return false;
}

let timer = null;
const changedFiles = new Set();
let isPushing = false;
let pendingTrigger = false;

async function git(...args) {
  return exec('git', args);
}

async function sync() {
  if (isPushing) {
    pendingTrigger = true;
    return;
  }
  isPushing = true;
  pendingTrigger = false;

  try {
    const { stdout: status } = await git('status', '--porcelain');
    if (!status.trim()) {
      changedFiles.clear();
      isPushing = false;
      return;
    }

    const filesList = Array.from(changedFiles);
    const filesSummary = filesList.slice(0, 3).map((f) => f.replace(/\\/g, '/')).join(', ');
    const moreCount = filesList.length > 3 ? ` and ${filesList.length - 3} more` : '';
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const summary = filesSummary ? ` (${filesSummary}${moreCount})` : '';
    const commitMsg = `Auto-update${summary} at ${now}`;

    console.log(`[autopush] Changes detected. Staging files...`);
    await git('add', '.');

    const { stdout: staged } = await git('status', '--porcelain');
    if (!staged.trim()) {
      console.log(`[autopush] No changes staged after git add (ignored files only).`);
      changedFiles.clear();
      isPushing = false;
      return;
    }

    console.log(`[autopush] Committing: "${commitMsg}"`);
    await git('commit', '-m', commitMsg);

    console.log(`[autopush] Pushing to origin main...`);
    await git('push', 'origin', 'main');
    console.log(`[autopush] Push successful at ${new Date().toLocaleTimeString()}!`);

    changedFiles.clear();
  } catch (err) {
    console.error(`[autopush] Error during sync:`, err.message || err);
  } finally {
    isPushing = false;
    if (pendingTrigger) {
      triggerSync();
    }
  }
}

function triggerSync() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    sync();
  }, DEBOUNCE_MS);
}

console.log(`[autopush] Watching for changes in . (debounce ${DEBOUNCE_MS}ms)...`);
console.log(`[autopush] Press Ctrl+C to stop.`);

const watcher = watch('.', { recursive: true }, (eventType, filename) => {
  if (isIgnored(filename)) return;
  changedFiles.add(filename);
  console.log(`[autopush] Detected ${eventType} on ${filename}`);
  triggerSync();
});

process.on('SIGINT', () => {
  watcher.close();
  process.exit(0);
});
