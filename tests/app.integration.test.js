/* ========================================================
   Stage 1: integration tests for js/app.js and js/ui.js.
   Each test starts the real app on the real index.html and
   acts like a user: typing, clicking, pressing keys, dragging.
   It then checks what is on screen AND what was saved, so a
   page reload would show the same thing.
   ======================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  startApp, cleanUp, $, submitTask, shownTitles, clickTask, savedTasks, toastText, task,
} from './helpers/loadApp.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanUp();
});

describe('starting the app', () => {
  it('shows the empty state and zero stats when nothing is saved', () => {
    startApp();
    expect(shownTitles()).toEqual([]);
    expect($('emptyState').hidden).toBe(false);
    expect($('emptyStateTitle').textContent).toBe('Nothing here yet');
    expect($('statTotal').textContent).toBe('0');
    expect($('statPercent').textContent).toBe('0%');
  });

  it('shows saved tasks and correct stats after a reload', () => {
    startApp([
      task('a', { title: 'Write report', completed: true }),
      task('b', { title: 'Book room', priority: 'high' }),
    ]);
    expect(shownTitles()).toEqual(['Write report', 'Book room']);
    expect($('statTotal').textContent).toBe('2');
    expect($('statActive').textContent).toBe('1');
    expect($('statCompleted').textContent).toBe('1');
    expect($('statHigh').textContent).toBe('1');
    expect($('statPercent').textContent).toBe('50%');
    expect($('countCompleted').textContent).toBe('1');
  });

  it('applies the saved dark theme on start', () => {
    localStorage.setItem('taskline_theme', 'dark');
    startApp();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect($('themeToggle').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('adding tasks', () => {
  it('adds a task, shows it at the top, saves it and resets the form', () => {
    startApp([task('old', { title: 'Old task' })]);
    submitTask({ title: '  Revise for exam  ', description: 'Chapters 1-3', priority: 'high', dueDate: '2026-12-08' });

    expect(shownTitles()).toEqual(['Revise for exam', 'Old task']);
    const saved = savedTasks()[0];
    expect(saved).toMatchObject({
      title: 'Revise for exam',
      description: 'Chapters 1-3',
      priority: 'high',
      dueDate: '2026-12-08',
      recurrence: null,
      completed: false,
    });
    expect(saved.updatedAt).toBeTruthy();
    expect(toastText()).toBe('Task added.');
    expect($('taskTitle').value).toBe('');
  });

  it('refuses an empty title and shows an error next to the field', () => {
    startApp();
    submitTask({ title: '   ' });
    expect(savedTasks()).toEqual([]);
    expect($('titleError').textContent).toBe('Please enter a task title.');
    expect($('taskTitle').classList.contains('is-invalid')).toBe(true);
  });

  it('clears the title error as soon as the user types', () => {
    startApp();
    submitTask({ title: '' });
    $('taskTitle').value = 'x';
    $('taskTitle').dispatchEvent(new Event('input'));
    expect($('titleError').textContent).toBe('');
  });

  it('refuses a title over 120 characters', () => {
    startApp();
    submitTask({ title: 'x'.repeat(121) });
    expect(savedTasks()).toEqual([]);
    expect($('titleError').textContent).toMatch(/120 characters/);
  });

  it('refuses a priority that is not low, medium or high (A3)', () => {
    startApp();
    const option = document.createElement('option');
    option.value = 'urgent';
    $('taskPriority').append(option);
    submitTask({ title: 'Hack', priority: 'urgent' });
    expect(savedTasks()).toEqual([]);
    expect($('priorityError').textContent).toBe('Please choose a valid priority.');
  });

  it('refuses an impossible due date (A3)', () => {
    startApp();
    // Bypass the date picker, as a script or old browser could.
    Object.defineProperty($('taskDueDate'), 'value', { value: '2026-02-30', configurable: true });
    submitTask({ title: 'Bad date' });
    expect(savedTasks()).toEqual([]);
    expect($('dueDateError').textContent).toBe('Please enter a valid due date.');
  });

  it('keeps what the user typed and warns them when saving fails (A1)', () => {
    startApp();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    submitTask({ title: 'Will not save' });

    expect(shownTitles()).toEqual([]);
    expect($('taskTitle').value).toBe('Will not save');
    expect(toastText()).toMatch(/could not be saved/);
  });
});

describe('recurring tasks (B1) through the form', () => {
  it('shows the "every N days" box only for a custom repeat', () => {
    startApp();
    $('taskRecurrence').value = 'custom';
    $('taskRecurrence').dispatchEvent(new Event('change'));
    expect($('customIntervalField').hidden).toBe(false);
    $('taskRecurrence').value = 'weekly';
    $('taskRecurrence').dispatchEvent(new Event('change'));
    expect($('customIntervalField').hidden).toBe(true);
  });

  it('needs a due date before a task can repeat', () => {
    startApp();
    submitTask({ title: 'Gym', repeat: 'weekly', dueDate: '' });
    expect(savedTasks()).toEqual([]);
    expect($('dueDateError').textContent).toBe('Choose a due date for a recurring task.');
  });

  it('refuses a custom interval outside 1 to 3650 days', () => {
    startApp();
    submitTask({ title: 'Odd', repeat: 'custom', interval: 0, dueDate: '2026-12-01' });
    expect(savedTasks()).toEqual([]);
    expect($('recurrenceError').textContent).toMatch(/1 to 3650/);
  });

  it('saves a custom repeat and shows its badge', () => {
    startApp();
    submitTask({ title: 'Water plants', repeat: 'custom', interval: 3, dueDate: '2026-12-01' });
    expect(savedTasks()[0].recurrence).toEqual({ frequency: 'custom', intervalDays: 3 });
    expect(document.querySelector('.badge--recurrence')).not.toBeNull();
  });

  it('ticking a weekly task creates exactly one next copy, even after untick and tick again', () => {
    startApp();
    submitTask({ title: 'Gym', repeat: 'weekly', dueDate: '2026-12-01' });

    clickTask('Gym', 'toggle');
    expect(savedTasks()).toHaveLength(2);
    const next = savedTasks().find((t) => !t.completed);
    expect(next.dueDate).toBe('2026-12-08');
    expect(toastText()).toBe('Marked as complete.');

    const done = savedTasks().find((t) => t.completed);
    expect(done.recurrence).toBeNull();

    // untick the finished one, then tick it again: no second copy
    const doneItem = document.querySelector(`[data-id="${done.id}"] [data-action="toggle"]`);
    doneItem.click();
    document.querySelector(`[data-id="${done.id}"] [data-action="toggle"]`).click();
    expect(savedTasks()).toHaveLength(2);
  });

  it('monthly on the 31st moves to the last day of a short month', () => {
    startApp();
    submitTask({ title: 'Rent', repeat: 'monthly', dueDate: '2027-01-31' });
    clickTask('Rent', 'toggle');
    expect(savedTasks().find((t) => !t.completed).dueDate).toBe('2027-02-28');
  });
});

describe('editing tasks', () => {
  it('fills the form, saves the change and leaves edit mode', () => {
    startApp([task('a', { title: 'Draft', recurrence: { frequency: 'custom', intervalDays: 5 }, dueDate: '2026-12-02' })]);
    clickTask('Draft', 'edit');

    expect($('taskTitle').value).toBe('Draft');
    expect($('taskRecurrence').value).toBe('custom');
    expect($('taskRecurrenceInterval').value).toBe('5');
    expect($('submitBtnLabel').textContent).toBe('Save changes');
    expect($('cancelEditBtn').hidden).toBe(false);

    submitTask({ title: 'Final', repeat: '' });
    expect(shownTitles()).toEqual(['Final']);
    expect(savedTasks()[0]).toMatchObject({ id: 'a', title: 'Final', recurrence: null });
    expect(toastText()).toBe('Task updated.');
    expect($('submitBtnLabel').textContent).toBe('Add task');
    expect($('cancelEditBtn').hidden).toBe(true);
  });

  it('Cancel and the Escape key both leave edit mode without saving', () => {
    startApp([task('a', { title: 'Keep me' })]);
    const before = localStorage.getItem('taskline_tasks');
    clickTask('Keep me', 'edit');
    $('taskTitle').value = 'Changed';
    $('cancelEditBtn').click();
    expect($('taskTitle').value).toBe('');
    expect(localStorage.getItem('taskline_tasks')).toBe(before); // nothing was re-saved

    clickTask('Keep me', 'edit');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect($('submitBtnLabel').textContent).toBe('Add task');
    expect(shownTitles()).toEqual(['Keep me']);
  });
});

describe('deleting, undo and clear completed (C5)', () => {
  it('deletes a task, then Undo puts it back in the same place', async () => {
    startApp([task('a', { title: 'First' }), task('b', { title: 'Second' }), task('c', { title: 'Third' })]);
    clickTask('Second', 'delete');
    await vi.advanceTimersByTimeAsync(400); // exit animation fallback

    expect(shownTitles()).toEqual(['First', 'Third']);
    expect(toastText()).toContain('Task deleted.');
    document.querySelector('.toast__action').click();

    expect(shownTitles()).toEqual(['First', 'Second', 'Third']);
    expect(savedTasks().map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(toastText()).toBe('Restored 1 task.');
  });

  it('Ctrl+Z undoes a delete, but not while the user is typing', async () => {
    startApp([task('a', { title: 'Only' })]);
    clickTask('Only', 'delete');
    await vi.advanceTimersByTimeAsync(400);

    $('taskTitle').focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    expect(shownTitles()).toEqual([]);

    $('taskTitle').blur();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    expect(shownTitles()).toEqual(['Only']);
  });

  it('deleting the task being edited also leaves edit mode', async () => {
    startApp([task('a', { title: 'Editing' })]);
    clickTask('Editing', 'edit');
    clickTask('Editing', 'delete');
    await vi.advanceTimersByTimeAsync(400);
    expect($('submitBtnLabel').textContent).toBe('Add task');
  });

  it('a failed delete leaves the task on screen and in storage (A1)', async () => {
    startApp([task('a', { title: 'Stay' })]);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    clickTask('Stay', 'delete');
    await vi.advanceTimersByTimeAsync(400);
    expect(shownTitles()).toEqual(['Stay']);
    expect(toastText()).toMatch(/could not be saved/);
  });

  it('clears only completed tasks and can undo the clear', () => {
    startApp([task('a', { title: 'Done 1', completed: true }), task('b', { title: 'Open' }), task('c', { title: 'Done 2', completed: true })]);
    $('clearCompletedBtn').click();
    expect(shownTitles()).toEqual(['Open']);
    expect(toastText()).toContain('Cleared 2 completed tasks.');

    document.querySelector('.toast__action').click();
    expect(shownTitles()).toEqual(['Done 1', 'Open', 'Done 2']);
    expect(toastText()).toBe('Restored 2 tasks.');
  });

  it('says so when there is nothing to clear', () => {
    startApp([task('a')]);
    $('clearCompletedBtn').click();
    expect(toastText()).toBe('No completed tasks to clear.');
  });
});

describe('filters, search and keyboard', () => {
  const three = () => startApp([
    task('a', { title: 'Buy milk', completed: true }),
    task('b', { title: 'Call mum', description: 'about the milk run' }),
    task('c', { title: 'Pay rent' }),
  ]);

  it('Active and Completed filters show the right tasks and highlight the button', () => {
    three();
    document.querySelector('.filter-btn[data-filter="active"]').click();
    expect(shownTitles()).toEqual(['Call mum', 'Pay rent']);
    expect(document.querySelector('.filter-btn[data-filter="active"]').classList.contains('is-active')).toBe(true);

    document.querySelector('.filter-btn[data-filter="completed"]').click();
    expect(shownTitles()).toEqual(['Buy milk']);
  });

  it('shows a helpful empty state for each filter', () => {
    startApp([task('a')]);
    document.querySelector('.filter-btn[data-filter="completed"]').click();
    expect($('emptyStateTitle').textContent).toBe('No completed tasks');
    $('clearCompletedBtn').click();
    document.querySelector('.filter-btn[data-filter="active"]').click();
    expect(shownTitles()).toEqual(['Task a']);
  });

  it('search matches title or description, case-insensitive, after a short pause', () => {
    three();
    $('searchInput').value = '  MILK ';
    $('searchInput').dispatchEvent(new Event('input'));
    expect(shownTitles()).toHaveLength(3); // not yet: debounced
    vi.advanceTimersByTime(250);
    expect(shownTitles()).toEqual(['Buy milk', 'Call mum']);

    $('searchInput').value = 'zzz';
    $('searchInput').dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(250);
    expect($('emptyStateTitle').textContent).toBe('No matches found');
    expect($('emptyStateText').textContent).toContain('"zzz"');
  });

  it('Ctrl+F jumps to the search box', () => {
    three();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }));
    expect(document.activeElement).toBe($('searchInput'));
  });
});

describe('theme', () => {
  it('the toggle switches theme and remembers it', () => {
    startApp();
    $('themeToggle').click();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('taskline_theme')).toBe('dark');
    $('themeToggle').click();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem('taskline_theme')).toBe('light');
  });
});

describe('drag and drop (A2)', () => {
  // jsdom has no layout, so each item gets a fake 50px-tall box.
  function fakeLayout() {
    document.querySelectorAll('#taskList .task-item').forEach((el, i) => {
      el.getBoundingClientRect = () => ({ top: i * 50, bottom: i * 50 + 50, height: 50 });
    });
  }
  const dataTransfer = () => ({ setData() {}, effectAllowed: '', dropEffect: '' });
  function drag(fromId, toId, clientY) {
    const list = $('taskList');
    const from = list.querySelector(`[data-id="${fromId}"]`);
    const to = toId ? list.querySelector(`[data-id="${toId}"]`) : list;
    const fire = (el, type, extra = {}) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { dataTransfer: dataTransfer(), clientY, ...extra });
      el.dispatchEvent(e);
    };
    fire(from, 'dragstart');
    fire(to, 'dragover');
    fire(to, 'drop');
    fire(from, 'dragend');
  }

  it('moves a task below another and saves the new order', () => {
    startApp([task('a', { title: 'A' }), task('b', { title: 'B' }), task('c', { title: 'C' })]);
    fakeLayout();
    drag('a', 'c', 140); // lower half of C
    expect(shownTitles()).toEqual(['B', 'C', 'A']);
    expect(savedTasks().map((t) => t.id)).toEqual(['b', 'c', 'a']);
    expect(toastText()).toBe('Task order saved.');
  });

  it('dropping onto empty space above the list moves the task to the top', () => {
    startApp([task('a', { title: 'A' }), task('b', { title: 'B' })]);
    fakeLayout();
    drag('b', null, -10);
    expect(shownTitles()).toEqual(['B', 'A']);
  });

  it('with a filter on, hidden tasks keep their place', () => {
    startApp([
      task('a', { title: 'A' }),
      task('x', { title: 'Hidden', completed: true }),
      task('b', { title: 'B' }),
    ]);
    document.querySelector('.filter-btn[data-filter="active"]').click();
    fakeLayout();
    drag('b', 'a', 10); // upper half of A
    expect(savedTasks().map((t) => t.id)).toEqual(['b', 'x', 'a']);
  });

  it('dropping a task onto itself changes nothing', () => {
    startApp([task('a', { title: 'A' }), task('b', { title: 'B' })]);
    const before = localStorage.getItem('taskline_tasks');
    fakeLayout();
    drag('a', 'a', 10);
    expect(localStorage.getItem('taskline_tasks')).toBe(before); // nothing re-saved
    expect(toastText()).not.toBe('Task order saved.');
  });
});

describe('safe rendering through the real app (A5)', () => {
  it('a stored task with HTML in it is shown as plain text, not run', () => {
    // Raw storage write: this is what an attacker or a bad sync could leave behind.
    localStorage.setItem('taskline_tasks', JSON.stringify({ version: 2, tasks: [
      task('a', { title: '<img src=x onerror="window.hacked=1">' }),
    ] }));
    startApp();
    expect(document.querySelector('#taskList img')).toBeNull();
    expect(shownTitles()).toEqual(['<img src=x onerror="window.hacked=1">']);
    expect(window.hacked).toBeUndefined();
  });
});
