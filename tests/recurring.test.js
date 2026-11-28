import { describe, it, expect, beforeEach, vi } from 'vitest';
import utilsModule from '../js/utils.js';
import storageModule from '../js/storage.js';
import appModule from '../js/app.js';

const { nextRecurrenceDate } = utilsModule;
const { TaskStorage } = storageModule;
const { TaskApp } = appModule;

const task = (id, extra = {}) => ({
  id,
  title: 'Pay rent',
  description: '',
  priority: 'medium',
  dueDate: '2026-01-31',
  completed: false,
  createdDate: '2026-01-01T09:00:00.000Z',
  recurrence: 'monthly',
  ...extra,
});

describe('recurring tasks (B1)', () => {
  beforeEach(() => localStorage.clear());

  it.each([
    ['daily', '2026-02-01', 1],
    ['weekly', '2026-02-07', 1],
    ['monthly', '2026-02-28', 1],
    ['custom', '2026-02-03', 3],
  ])('calculates the next %s occurrence', (frequency, expected, interval) => {
    expect(nextRecurrenceDate('2026-01-31', frequency, interval)).toBe(expected);
  });

  it('clamps a monthly recurrence to leap-day and keeps its original day later', () => {
    expect(nextRecurrenceDate('2028-01-31', 'monthly')).toBe('2028-02-29');
    expect(nextRecurrenceDate('2026-02-28', 'monthly', 1, 31)).toBe('2026-03-31');
  });

  it('completes the task and saves its next occurrence together', () => {
    const storage = new TaskStorage();
    const original = task('rent');
    storage.saveTasks([original]);

    const app = Object.create(TaskApp.prototype);
    app.tasks = [original];
    app.storage = storage;
    app.ui = { showToast: vi.fn() };
    app._render = vi.fn();
    app._toggleTask('rent');

    const saved = storage.loadTasks();
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({
      title: 'Pay rent',
      completed: false,
      dueDate: '2026-02-28',
      recurrence: 'monthly',
      recurrenceAnchorDay: 31,
    });
    expect(saved[1]).toMatchObject({ id: 'rent', completed: true });
    expect(app.ui.showToast).toHaveBeenCalledWith('Task completed; next occurrence added.');
  });

  it('does not create another occurrence when marking a completed task active', () => {
    const storage = new TaskStorage();
    const completed = task('rent', { completed: true });
    storage.saveTasks([completed]);

    const app = Object.create(TaskApp.prototype);
    app.tasks = [completed];
    app.storage = storage;
    app.ui = { showToast: vi.fn() };
    app._render = vi.fn();
    app._toggleTask('rent');

    expect(storage.loadTasks()).toHaveLength(1);
    expect(storage.loadTasks()[0].completed).toBe(false);
  });

  it('preserves the original monthly anchor when editing a clamped occurrence', () => {
    const storage = new TaskStorage();
    const clamped = task('rent', {
      dueDate: '2026-02-28',
      recurrenceAnchorDay: 31,
    });
    storage.saveTasks([clamped]);
    document.body.innerHTML = `
      <form id="taskForm"><input id="taskId"></form>
      <span id="titleError"></span><span id="priorityError"></span>
      <span id="dueDateError"></span><span id="recurrenceError"></span>
      <input id="taskTitle"><input id="taskPriority"><input id="taskDueDate">
      <select id="taskRecurrence"></select><input id="recurrenceInterval">
      <div id="recurrenceIntervalField"></div>
      <span id="submitBtnLabel"></span><button id="submitBtn"><span class="btn__icon"></span></button>
      <button id="cancelEditBtn"></button>
    `;

    const app = Object.create(TaskApp.prototype);
    app.tasks = [clamped];
    app.storage = storage;
    app.editingTaskId = 'rent';
    app.ui = { clearFieldError: vi.fn(), showToast: vi.fn() };
    app._render = vi.fn();
    app._saveEdit({
      title: 'Pay rent',
      description: '',
      priority: 'medium',
      dueDate: '2026-02-28',
      recurrence: 'monthly',
      recurrenceInterval: 1,
    });

    expect(storage.loadTasks()[0].recurrenceAnchorDay).toBe(31);
  });
});
