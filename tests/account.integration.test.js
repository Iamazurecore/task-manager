/* ========================================================
   Stage 1: integration tests for js/account.js (FEAT #11/#13).
   The real account panel runs on the real index.html. The
   login service and cloud sync are fakes, so no test ever
   talks to the real Supabase or needs the internet.
   ======================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { startApp, cleanUp, loadPage, $ } from './helpers/loadApp.js';

const ALICE = { id: 'user-1', email: 'alice@example.com', user_metadata: { display_name: 'Alice Smith' } };

/** A pretend AuthService with the same methods the panel calls. */
function fakeAuth({ available = true, user = null } = {}) {
  const listeners = [];
  return {
    isAvailable: () => available,
    getUser: vi.fn(async () => user),
    onChange: (fn) => listeners.push(fn),
    signIn: vi.fn(async () => ({ user: ALICE })),
    signUp: vi.fn(async () => ({ user: ALICE })),
    signOut: vi.fn(async () => {}),
    deleteAccount: vi.fn(async () => null),
    emit: (u) => listeners.forEach((fn) => fn(u)),
  };
}

/** A pretend SyncService. */
function fakeSync({ result = { ok: true }, pending = 0 } = {}) {
  return {
    syncNow: vi.fn(async () => result),
    pendingGuestTasks: vi.fn(() => pending),
    resolveGuestTasks: vi.fn(),
    clearAccountData: vi.fn(),
  };
}

let hooks;
function openPanel({ auth = fakeAuth(), sync = null } = {}) {
  startApp(); // makes AccountPanel and helpers global on a real page
  loadPage(); // fresh page just for the panel under test
  hooks = { onToggleTheme: vi.fn(), notify: vi.fn(), onTasksReplaced: vi.fn(), sync };
  return new globalThis.AccountPanel(auth, hooks);
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
function fillAndSubmit({ email = 'alice@example.com', password = 'longenough', name = '' } = {}) {
  $('accountEmail').value = email;
  $('accountPassword').value = password;
  $('accountName').value = name;
  $('accountForm').dispatchEvent(new Event('submit', { cancelable: true }));
}

beforeEach(() => {
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanUp();
});

describe('guest mode', () => {
  it('the app starts in guest mode when Supabase is not loaded', () => {
    startApp();
    expect($('accountBtn').textContent).toBe('Sign in');
    expect($('accountUnavailable').hidden).toBe(false);
    expect($('accountForm').hidden).toBe(true);
  });

  it('shows the sign-in form when accounts are available', () => {
    openPanel();
    expect($('accountUnavailable').hidden).toBe(true);
    expect($('accountForm').hidden).toBe(false);
    expect($('accountSubmit').textContent).toBe('Sign in');
    expect($('accountNameField').hidden).toBe(true);
  });
});

describe('opening and closing the panel', () => {
  it('opens on click and closes with the X, the backdrop or Escape', async () => {
    const panel = openPanel();
    $('accountBtn').click();
    await flush();
    expect(panel.isOpen()).toBe(true);
    expect($('accountPanel').classList.contains('is-open')).toBe(true);
    expect($('accountBtn').getAttribute('aria-expanded')).toBe('true');

    document.querySelector('.account__close').click();
    expect(panel.isOpen()).toBe(false);
    expect($('accountBtn').getAttribute('aria-expanded')).toBe('false');

    $('accountBtn').click();
    $('accountBackdrop').click();
    expect(panel.isOpen()).toBe(false);

    $('accountBtn').click();
    $('accountPanel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.isOpen()).toBe(false);
  });
});

describe('signing in and creating an account', () => {
  it('signs in and shows the user’s initials and details', async () => {
    const auth = fakeAuth();
    openPanel({ auth });
    fillAndSubmit();
    await flush();

    expect(auth.signIn).toHaveBeenCalledWith({ email: 'alice@example.com', password: 'longenough' });
    expect($('accountBtn').textContent).toBe('AS');
    expect($('accountUser').hidden).toBe(false);
    expect($('accountDisplayName').textContent).toBe('Alice Smith');
    expect($('accountEmailShown').textContent).toBe('alice@example.com');
    expect($('accountPassword').value).toBe(''); // password not left in the box
    expect(hooks.notify).toHaveBeenCalledWith('Signed in.');
  });

  it('shows the server’s error and keeps the user signed out', async () => {
    const auth = fakeAuth();
    auth.signIn.mockResolvedValue({ error: 'Wrong email or password.' });
    openPanel({ auth });
    fillAndSubmit();
    await flush();

    expect($('accountMessage').textContent).toBe('Wrong email or password.');
    expect($('accountMessage').classList.contains('is-error')).toBe(true);
    expect($('accountBtn').textContent).toBe('Sign in');
    expect($('accountSubmit').disabled).toBe(false);
  });

  it('switches to sign-up, shows the name box and creates an account', async () => {
    const auth = fakeAuth();
    openPanel({ auth });
    $('accountModeSignUp').click();
    expect($('accountNameField').hidden).toBe(false);
    expect($('accountSubmit').textContent).toBe('Create account');
    expect($('accountPassword').autocomplete).toBe('new-password');

    fillAndSubmit({ name: 'Alice Smith' });
    await flush();
    expect(auth.signUp).toHaveBeenCalledWith({ email: 'alice@example.com', password: 'longenough', name: 'Alice Smith' });
    expect(hooks.notify).toHaveBeenCalledWith('Account created. You are signed in.');
  });

  it('asks the user to confirm their email when the server requires it', async () => {
    const auth = fakeAuth();
    auth.signUp.mockResolvedValue({ needsConfirmation: true });
    openPanel({ auth });
    $('accountModeSignUp').click();
    fillAndSubmit({ name: 'Alice' });
    await flush();

    expect($('accountMessage').textContent).toMatch(/Check your email/);
    expect($('accountSubmit').textContent).toBe('Sign in'); // back to sign-in mode
    expect($('accountBtn').textContent).toBe('Sign in');
  });

  it('a user who is already signed in is shown on page load', async () => {
    openPanel({ auth: fakeAuth({ user: ALICE }) });
    await flush();
    expect($('accountBtn').textContent).toBe('AS');
  });
});

describe('cloud sync messages (FEAT #13)', () => {
  it('syncs once on sign-in and reports the time', async () => {
    const sync = fakeSync({ result: { ok: true, changedLocally: true } });
    openPanel({ sync });
    fillAndSubmit();
    await flush();

    expect(sync.syncNow).toHaveBeenCalledWith('user-1');
    expect($('accountSyncStatus').textContent).toMatch(/^Synced at .*backed up/);
    expect(hooks.onTasksReplaced).toHaveBeenCalled();
  });

  it('explains a failed sync, and says "offline" when there is no connection', async () => {
    const sync = fakeSync({ result: { ok: false, error: 'Server said no.' } });
    const panel = openPanel({ auth: fakeAuth({ user: ALICE }), sync });
    await flush();
    expect($('accountSyncStatus').textContent).toBe('Not synced: Server said no.');

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await panel.syncNow();
    expect($('accountSyncStatus').textContent).toMatch(/^Offline\./);
  });

  it('waits 1.5 seconds after a change, then syncs only once', async () => {
    vi.useFakeTimers();
    const sync = fakeSync();
    const panel = openPanel({ sync });
    await vi.advanceTimersByTimeAsync(0); // let the panel finish its start-up check
    panel.user = ALICE;
    panel.scheduleSync();
    panel.scheduleSync();
    panel.scheduleSync();
    expect(sync.syncNow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1600);
    expect(sync.syncNow).toHaveBeenCalledTimes(1);
  });

  it('does not sync for guests', async () => {
    const sync = fakeSync();
    const panel = openPanel({ sync });
    panel.scheduleSync();
    expect(await panel.syncNow()).toEqual({ ok: false });
    expect(sync.syncNow).not.toHaveBeenCalled();
  });

  it('asks before copying guest tasks into a new account', async () => {
    const sync = fakeSync({ pending: 2 });
    const panel = openPanel({ sync });
    fillAndSubmit();
    await flush();

    expect($('accountMergeChoice').hidden).toBe(false);
    expect($('accountMergeText').textContent).toMatch(/are 2 tasks/);
    expect(panel.isOpen()).toBe(true);
    expect(sync.syncNow).not.toHaveBeenCalled();

    $('accountMergeCopy').click();
    await flush();
    expect(sync.resolveGuestTasks).toHaveBeenCalledWith('user-1', true);
    expect($('accountMergeChoice').hidden).toBe(true);
    expect(sync.syncNow).toHaveBeenCalled();
  });

  it('"Keep separate" leaves guest tasks out and refreshes the list', async () => {
    const sync = fakeSync({ pending: 1 });
    openPanel({ sync });
    fillAndSubmit();
    await flush();
    expect($('accountMergeText').textContent).toMatch(/is 1 task/);

    $('accountMergeKeep').click();
    await flush();
    expect(sync.resolveGuestTasks).toHaveBeenCalledWith('user-1', false);
    expect(hooks.onTasksReplaced).toHaveBeenCalled();
  });

  it('shows an error if guest tasks cannot be copied', async () => {
    const sync = fakeSync({ pending: 1 });
    sync.resolveGuestTasks.mockImplementation(() => { throw new Error('Storage is full.'); });
    openPanel({ sync });
    fillAndSubmit();
    await flush();
    $('accountMergeCopy').click();
    await flush();
    expect($('accountMessage').textContent).toBe('Storage is full.');
    expect($('accountMergeChoice').hidden).toBe(false);
  });
});

describe('signing out and deleting the account', () => {
  it('after a good sync, sign-out removes the account’s tasks from this device', async () => {
    const auth = fakeAuth({ user: ALICE });
    const sync = fakeSync();
    openPanel({ auth, sync });
    await flush();

    $('accountSignOut').click();
    await flush();
    expect(auth.signOut).toHaveBeenCalled();
    expect(sync.clearAccountData).toHaveBeenCalled();
    expect($('accountBtn').textContent).toBe('Sign in');
    expect(hooks.notify).toHaveBeenCalledWith('Signed out. Your tasks are safe in your account.');
  });

  // Sign-out fix: account tasks must never stay on screen as if they were guest tasks.
  it('if the latest changes are not backed up, it asks first and stays signed in', async () => {
    const auth = fakeAuth({ user: ALICE });
    const sync = fakeSync({ result: { ok: false, error: 'offline' } });
    openPanel({ auth, sync });
    await flush();

    $('accountSignOut').click();
    await flush();
    expect($('accountConfirmSignOut').hidden).toBe(false);
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(sync.clearAccountData).not.toHaveBeenCalled();
    expect($('accountBtn').textContent).toBe('AS');

    $('accountSignOutCancel').click();
    expect($('accountConfirmSignOut').hidden).toBe(true);
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('"Try again" signs out and clears the tasks once the backup works', async () => {
    const auth = fakeAuth({ user: ALICE });
    const sync = fakeSync({ result: { ok: false, error: 'offline' } });
    openPanel({ auth, sync });
    await flush();
    $('accountSignOut').click();
    await flush();

    sync.syncNow.mockResolvedValue({ ok: true });
    $('accountSignOutRetry').click();
    await flush();
    expect(auth.signOut).toHaveBeenCalled();
    expect(sync.clearAccountData).toHaveBeenCalled();
    expect(hooks.onTasksReplaced).toHaveBeenCalled();
    expect($('accountConfirmSignOut').hidden).toBe(true);
    expect(hooks.notify).toHaveBeenCalledWith('Signed out. Your tasks are safe in your account.');
  });

  it('"Sign out anyway" signs out and removes the account tasks, with a clear warning', async () => {
    const auth = fakeAuth({ user: ALICE });
    const sync = fakeSync({ result: { ok: false, error: 'offline' } });
    openPanel({ auth, sync });
    await flush();
    $('accountSignOut').click();
    await flush();

    $('accountSignOutAnyway').click();
    await flush();
    expect(auth.signOut).toHaveBeenCalled();
    expect(sync.clearAccountData).toHaveBeenCalled();
    expect($('accountBtn').textContent).toBe('Sign in');
    expect(hooks.notify).toHaveBeenCalledWith(expect.stringMatching(/not backed up were removed/));
  });

  it('while the guest-task question is still open, sign-out keeps those guest tasks', async () => {
    const auth = fakeAuth({ user: ALICE });
    const sync = fakeSync({ result: { ok: false, waitingForChoice: true } });
    openPanel({ auth, sync });
    await flush();
    $('accountSignOut').click();
    await flush();
    expect(auth.signOut).toHaveBeenCalled();
    expect(sync.clearAccountData).not.toHaveBeenCalled();
    expect($('accountConfirmSignOut').hidden).toBe(true);
  });

  it('signed out in another tab: the list is refreshed from storage', async () => {
    const auth = fakeAuth({ user: ALICE });
    openPanel({ auth, sync: fakeSync() });
    await flush();
    hooks.onTasksReplaced.mockClear();
    auth.emit(null);
    expect(hooks.onTasksReplaced).toHaveBeenCalled();
    expect($('accountBtn').textContent).toBe('Sign in');
  });

  it('with the real storage and sync code, signing out leaves 0 tasks on screen', async () => {
    // A pretend Supabase that accepts every download and upload.
    const ok = Promise.resolve({ data: [], error: null });
    const client = { from: () => ({ select: () => ok, upsert: () => ok }) };
    const storage = new globalThis.TaskStorage();
    const sync = new globalThis.SyncService(client, storage);

    // Alice signed in on this device earlier and has two tasks.
    localStorage.setItem('taskline_sync_meta', JSON.stringify({ userId: 'user-1' }));
    storage.saveTasks([
      { id: 'a', title: 'Old task', description: '', priority: 'medium', dueDate: '2026-11-22', recurrence: null, completed: false, createdDate: '2026-11-20T09:00:00.000Z' },
      { id: 'b', title: 'Another', description: '', priority: 'low', dueDate: '', recurrence: null, completed: false, createdDate: '2026-11-21T09:00:00.000Z' },
    ]);
    expect(storage.loadTasks()).toHaveLength(2);

    openPanel({ auth: fakeAuth({ user: ALICE }), sync });
    await flush();
    await flush();
    $('accountSignOut').click();
    await flush();
    await flush();

    expect(storage.loadTasks()).toEqual([]);
    expect(storage.loadTrash()).toEqual([]);
  });

  it('delete asks first; Cancel hides the question', async () => {
    openPanel({ auth: fakeAuth({ user: ALICE }) });
    await flush();
    $('accountDelete').click();
    expect($('accountConfirmDelete').hidden).toBe(false);
    $('accountDeleteCancel').click();
    expect($('accountConfirmDelete').hidden).toBe(true);
  });

  it('confirming delete removes the account and its local copies', async () => {
    const auth = fakeAuth({ user: ALICE });
    const sync = fakeSync();
    const panel = openPanel({ auth, sync });
    await flush();
    $('accountBtn').click();
    $('accountDelete').click();
    $('accountDeleteConfirm').click();
    await flush();

    expect(auth.deleteAccount).toHaveBeenCalled();
    expect(sync.clearAccountData).toHaveBeenCalled();
    expect(panel.isOpen()).toBe(false);
    expect($('accountBtn').textContent).toBe('Sign in');
    expect(hooks.notify).toHaveBeenCalledWith(expect.stringMatching(/account and its tasks were deleted/));
  });

  it('a failed delete shows the error and keeps the user signed in', async () => {
    const auth = fakeAuth({ user: ALICE });
    auth.deleteAccount.mockResolvedValue('Could not delete your account. Please try again.');
    openPanel({ auth });
    await flush();
    $('accountDeleteConfirm').click();
    await flush();
    expect($('accountMessage').textContent).toMatch(/Could not delete/);
    expect($('accountBtn').textContent).toBe('AS');
  });
});

describe('theme button in the panel', () => {
  it('calls the app’s theme toggle', () => {
    openPanel();
    $('accountTheme').click();
    expect(hooks.onToggleTheme).toHaveBeenCalled();
  });
});
