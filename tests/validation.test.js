import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import validationModule from '../js/validation.js';
import storageModule from '../js/storage.js';

const { validateTask, validateTaskList } = validationModule;
const { TaskStorage } = storageModule;

const task = (id, extra = {}) => ({
  id,
  title: `Task ${id}`,
  description: '',
  priority: 'medium',
  dueDate: '',
  completed: false,
  createdDate: '2026-11-10T09:00:00.000Z',
  ...extra,
});

describe('task data validation (A3)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('accepts valid existing tasks and recurring tasks', () => {
    expect(validateTask(task('legacy')).valid).toBe(true);
    expect(validateTask(task('weekly', {
      dueDate: '2026-11-30',
      recurrence: 'weekly',
    })).valid).toBe(true);
  });

  it.each([
    ['priority', { priority: 'urgent' }],
    ['impossible date', { dueDate: '2026-02-29' }],
    ['malformed date', { dueDate: '2026/11/30' }],
    ['missing ID', { id: '' }],
    ['unsafe ID', { id: 'id"><img>' }],
    ['missing title', { title: '   ' }],
    ['invalid completion value', { completed: 'false' }],
    ['custom recurrence without interval', { dueDate: '2026-11-30', recurrence: 'custom' }],
  ])('rejects a task with %s', (_case, override) => {
    expect(validateTask(task('valid', override)).valid).toBe(false);
  });

  it('rejects duplicate IDs in a task list', () => {
    expect(validateTaskList([task('same'), task('same')])).toMatchObject({ valid: false });
  });

  it('skips malformed and duplicate stored tasks without rewriting the original data', () => {
    const storage = new TaskStorage();
    const saved = [task('good'), task('bad', { priority: '<img>' }), task('good')];
    localStorage.setItem('taskline_tasks', JSON.stringify(saved));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(storage.loadTasks().map((entry) => entry.id)).toEqual(['good']);
    expect(JSON.parse(localStorage.getItem('taskline_tasks'))).toEqual(saved);
  });

  it('rejects invalid data before replacing persisted tasks', () => {
    const storage = new TaskStorage();
    expect(() => storage.replaceAll([task('bad', { dueDate: '2026-13-01' })]))
      .toThrow(/Task data is invalid/);
    expect(storage.loadTasks()).toEqual([]);
  });
});
