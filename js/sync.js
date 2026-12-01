/* ========================================================
   sync.js — FEAT #13: keeps the tasks on this device and the
   tasks in the user's Supabase account in step.

   Offline first: the app always saves on the device first.
   Sync then compares each task with the cloud copy and keeps
   the most recent version ("last write wins"). Deletions travel
   too, using the trash from C5 (soft delete).
   ======================================================== */

const SYNC_META_KEY = 'taskline_sync_meta';

/* In the browser, friendlyAuthError (auth.js) and StorageError (storage.js)
   are already loaded by earlier <script> tags; in the Node tests they are required. */
function syncDeps() {
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    return { friendly: require('./auth.js').friendlyAuthError, StorageErr: require('./storage.js').StorageError };
  }
  return { friendly: friendlyAuthError, StorageErr: StorageError };
}
const GUEST_BACKUP_KEY = 'taskline_guest_tasks';

const toTime = (iso) => {
  const t = Date.parse(iso || '');
  return Number.isNaN(t) ? 0 : t;
};

/* ---- REFACTOR #21: the merge loop (CCN 17) was split into the small,
   named steps below. Same rules, same results; each step is simple
   enough to read and test on its own. ---- */

/**
 * This device's version of a task: the live task, or else its trash entry.
 * @returns {{deleted: boolean, time: number, task: Object}|null}
 */
function localVersion(liveTask, trashEntry) {
  if (liveTask) {
    return { deleted: false, time: toTime(liveTask.updatedAt || liveTask.createdDate), task: liveTask };
  }
  if (trashEntry) {
    return { deleted: true, time: toTime(trashEntry.deletedAt), task: trashEntry.task };
  }
  return null;
}

/**
 * The cloud's version of a task, from its database row.
 * @returns {{deleted: boolean, time: number, task: Object}|null}
 */
function cloudVersion(row) {
  if (!row) return null;
  return { deleted: Boolean(row.deleted_at), time: toTime(row.deleted_at || row.updated_at), task: row.data };
}

/**
 * Last write wins. Equal times mean both sides already match.
 * @returns {'upload'|'download'|'none'}
 */
function newerSide(mine, theirs) {
  if (mine && (!theirs || mine.time > theirs.time)) return 'upload';
  if (theirs && (!mine || theirs.time > mine.time)) return 'download';
  return 'none';
}

/** The database row that sends this device's version to the cloud. */
function uploadRow(id, mine) {
  const iso = new Date(mine.time || Date.now()).toISOString();
  return { id, data: mine.task, updated_at: iso, deleted_at: mine.deleted ? iso : null };
}

/**
 * Applies a newer cloud version to this device's list.
 * @returns {{tasks: Array<Object>, changed: boolean}}
 */
function applyCloudVersion(tasks, id, theirs, row) {
  const index = tasks.findIndex((task) => task.id === id);
  if (theirs.deleted) {
    // Deleted elsewhere later: remove it here, if it is still showing.
    if (index < 0) return { tasks, changed: false };
    return { tasks: tasks.filter((task) => task.id !== id), changed: true };
  }
  const incoming = { ...theirs.task, id, updatedAt: row.updated_at };
  if (index < 0) return { tasks: [incoming, ...tasks], changed: true }; // new here: show at the top
  const updated = [...tasks];
  updated[index] = incoming;
  return { tasks: updated, changed: true };
}

/**
 * Merges the device's tasks and trash with the cloud rows.
 * Pure function: no storage, no network, easy to test.
 *
 * @param {Array<Object>} localTasks - tasks on this device (with updatedAt)
 * @param {Array<Object>} localTrash - C5 trash entries { task, deletedAt }
 * @param {Array<Object>} remoteRows - cloud rows { id, data, updated_at, deleted_at }
 * @returns {{tasks: Array<Object>, upload: Array<Object>, changedLocally: boolean}}
 */
function mergeTasks(localTasks, localTrash, remoteRows) {
  const local = new Map(localTasks.map((task) => [task.id, task]));
  const trash = new Map(localTrash.map((entry) => [entry.task.id, entry]));
  const remote = new Map(remoteRows.map((row) => [row.id, row]));
  const ids = new Set([...local.keys(), ...trash.keys(), ...remote.keys()]);

  let tasks = [...localTasks];
  const upload = [];
  let changedLocally = false;

  ids.forEach((id) => {
    const mine = localVersion(local.get(id), trash.get(id));
    const theirs = cloudVersion(remote.get(id));
    const side = newerSide(mine, theirs);
    if (side === 'upload') {
      upload.push(uploadRow(id, mine));
    } else if (side === 'download') {
      const result = applyCloudVersion(tasks, id, theirs, remote.get(id));
      tasks = result.tasks;
      changedLocally = changedLocally || result.changed;
    }
  });

  return { tasks, upload, changedLocally };
}

class SyncService {
  /**
   * @param {Object|null} client - Supabase client, or null in guest mode
   * @param {TaskStorage} storage
   */
  constructor(client, storage) {
    this.client = client || null;
    this.storage = storage;
    this.running = false;
  }

  loadMeta() {
    try {
      return JSON.parse(localStorage.getItem(SYNC_META_KEY) || '{}') || {};
    } catch (error) {
      return {};
    }
  }

  _saveMeta(meta) {
    try {
      localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
    } catch (error) {
      console.warn('SyncService: could not save sync details', error);
    }
  }

  /**
   * True when this device holds guest tasks that have never been linked to
   * this account. Then the user must choose before anything is uploaded,
   * so someone else's tasks on a shared device never end up in their account.
   * @param {string} userId
   * @returns {number} how many tasks are waiting for a choice (0 = none)
   */
  pendingGuestTasks(userId) {
    if (this.loadMeta().userId === userId) return 0;
    return this.storage.loadTasks().length;
  }

  /**
   * The user's choice for the guest tasks on this device.
   * @param {string} userId
   * @param {boolean} copy - true: add them to the account; false: set them aside
   */
  resolveGuestTasks(userId, copy) {
    if (!copy) {
      const guestTasks = this.storage.loadTasks();
      try {
        localStorage.setItem(GUEST_BACKUP_KEY, JSON.stringify(guestTasks));
      } catch (error) {
        throw new (syncDeps().StorageErr)();
      }
      this.storage.replaceAll([]);
      this.storage.clearTrash();
    }
    this._saveMeta({ ...this.loadMeta(), userId });
  }

  /**
   * Two-way sync for the signed-in user.
   * @param {string} userId
   * @returns {Promise<{ok: boolean, changedLocally?: boolean, uploaded?: number, error?: string, waitingForChoice?: boolean}>}
   */
  async syncNow(userId) {
    // REFACTOR #21: split into checks, the sync itself and error wording.
    const blocked = this._whyCannotSync(userId);
    if (blocked) return blocked;
    this.running = true;
    try {
      return await this._runSync(userId);
    } catch (error) {
      return { ok: false, error: this._errorMessage(error) };
    } finally {
      this.running = false;
    }
  }

  /** @returns {Object|null} a result explaining why sync cannot start, or null if it can */
  _whyCannotSync(userId) {
    if (!this.client) return { ok: false, error: 'Accounts are not available right now.' };
    if (this.pendingGuestTasks(userId) > 0) return { ok: false, waitingForChoice: true };
    if (this.running) return { ok: false, error: 'A sync is already running.' };
    return null;
  }

  /** Download, merge, upload, then save the merged list on this device. */
  async _runSync(userId) {
    const { data: rows, error } = await this.client
      .from('tasks')
      .select('id, data, updated_at, deleted_at');
    if (error) return { ok: false, error: syncDeps().friendly(error) };

    const merged = mergeTasks(this.storage.loadTasks(), this.storage.loadTrash(), rows || []);

    if (merged.upload.length > 0) {
      const { error: upError } = await this.client
        .from('tasks')
        .upsert(merged.upload.map((row) => ({ ...row, user_id: userId })));
      if (upError) return { ok: false, error: syncDeps().friendly(upError) };
    }
    if (merged.changedLocally) {
      this.storage.replaceAll(merged.tasks);
    }
    this._saveMeta({ userId, lastSyncedAt: new Date().toISOString() });
    return { ok: true, changedLocally: merged.changedLocally, uploaded: merged.upload.length };
  }

  /** A storage problem keeps its own message; anything else is made friendly. */
  _errorMessage(error) {
    return error && error.name === 'StorageError' ? error.message : syncDeps().friendly(error);
  }

  /**
   * On sign-out: the account's tasks leave this device (they are safe in the
   * cloud) and any guest tasks set aside at sign-in come back.
   * Only call this after a successful sync, so nothing unsynced is lost.
   */
  clearAccountData() {
    let guestTasks = [];
    try {
      guestTasks = JSON.parse(localStorage.getItem(GUEST_BACKUP_KEY) || '[]');
      localStorage.removeItem(GUEST_BACKUP_KEY);
    } catch (error) {
      guestTasks = [];
    }
    this.storage.replaceAll(Array.isArray(guestTasks) ? guestTasks : []);
    this.storage.clearTrash();
    localStorage.removeItem(SYNC_META_KEY);
  }
}

/* Lets the automated tests load this file in Node. Browsers skip this block. */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SyncService, mergeTasks, SYNC_META_KEY, GUEST_BACKUP_KEY };
}
