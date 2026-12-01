/* ========================================================
   Test helper (Stage 1, integration tests).
   Loads the real index.html into the simulated browser and
   makes the app's classes and helpers global, exactly as the
   <script> tags do in a real browser. No real network is used.
   ======================================================== */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
// Loaded the same way as the other test files, so coverage is counted once.
// Same order as the <script> tags in index.html (vendor and config skipped).
import utils from '../../js/utils.js';
import validation from '../../js/validation.js';
import storage from '../../js/storage.js';
import auth from '../../js/auth.js';
import ui from '../../js/ui.js';
import sync from '../../js/sync.js';
import account from '../../js/account.js';
import app from '../../js/app.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

let exposed = false;
function exposeGlobals() {
  if (exposed) return;
  [utils, validation, storage, auth, ui, sync, account, app].forEach((mod) => Object.assign(globalThis, mod));
  exposed = true;
}

// Listeners added to document/window by one test must not leak into the next.
const added = [];
function track(target) {
  const original = target.addEventListener.bind(target);
  target.addEventListener = (type, fn, options) => {
    added.push([target, type, fn, options]);
    return original(type, fn, options);
  };
  return original;
}
const restoreDocument = track(document);
const restoreWindow = track(window);

/** Puts a fresh copy of the page's <body> into the document. */
export function loadPage() {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  const body = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'));
  document.body.innerHTML = body.replace(/<body[^>]*>/, '').replace(/<script[\s\S]*?<\/script>/g, '');
  document.documentElement.removeAttribute('data-theme');
}

/** Things jsdom does not have but the app calls. */
function stubBrowserOnlyApis() {
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  window.requestAnimationFrame = globalThis.requestAnimationFrame;
  Element.prototype.scrollIntoView = () => {};
}

/**
 * Starts the real app on a fresh page, in guest mode (no Supabase).
 * @param {Array<Object>} [savedTasks] - tasks already saved on this "device"
 * @returns {Object} the running TaskApp
 */
export function startApp(savedTasks) {
  exposeGlobals();
  stubBrowserOnlyApis();
  loadPage();
  if (savedTasks) {
    localStorage.setItem('taskline_tasks', JSON.stringify({ version: 2, tasks: savedTasks }));
  }
  delete window.supabase;
  return new globalThis.TaskApp();
}

/** Removes listeners and saved data left by the previous test. */
export function cleanUp() {
  added.splice(0).forEach(([target, type, fn, options]) => target.removeEventListener(type, fn, options));
  localStorage.clear();
  document.body.innerHTML = '';
}

/* ---------------- small user-action helpers ---------------- */

export const $ = (id) => document.getElementById(id);

/** Fills in the add/edit form and submits it, like a user pressing Enter. */
export function submitTask({ title, description = '', priority, dueDate, repeat, interval } = {}) {
  if (title !== undefined) $('taskTitle').value = title;
  $('taskDescription').value = description;
  if (priority !== undefined) $('taskPriority').value = priority;
  if (dueDate !== undefined) $('taskDueDate').value = dueDate;
  if (repeat !== undefined) {
    $('taskRecurrence').value = repeat;
    $('taskRecurrence').dispatchEvent(new Event('change'));
  }
  if (interval !== undefined) $('taskRecurrenceInterval').value = String(interval);
  $('taskForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
}

/** Titles of the tasks currently shown on screen, top to bottom. */
export const shownTitles = () =>
  [...document.querySelectorAll('#taskList .task-item .task-item__title')].map((el) => el.textContent);

/** Clicks a task's button: action is 'toggle', 'edit' or 'delete'. */
export function clickTask(title, action) {
  const item = [...document.querySelectorAll('#taskList .task-item')]
    .find((el) => el.querySelector('.task-item__title').textContent === title);
  if (!item) throw new Error(`No task on screen called "${title}"`);
  item.querySelector(`[data-action="${action}"]`).click();
}

/** Tasks as saved in localStorage (what survives a page reload). */
export const savedTasks = () => {
  const raw = JSON.parse(localStorage.getItem('taskline_tasks') || '{"tasks":[]}');
  return Array.isArray(raw) ? raw : raw.tasks;
};

export const toastText = () => $('toast').textContent;

export const task = (id, extra = {}) => ({
  id,
  title: `Task ${id}`,
  description: '',
  priority: 'medium',
  dueDate: '',
  recurrence: null,
  completed: false,
  createdDate: '2026-11-10T09:00:00.000Z',
  ...extra,
});
