import { describe, it, expect, beforeEach } from 'vitest';
import utilsModule from '../js/utils.js';
import storageModule from '../js/storage.js';

const { reorderVisibleTaskIds } = utilsModule;
const { TaskStorage } = storageModule;
const task = (id) => ({
  id,
  title: `Task ${id}`,
  description: '',
  priority: 'medium',
  dueDate: '',
  completed: false,
  createdDate: '2026-11-10T09:00:00.000Z',
});

describe('filtered drag-and-drop ordering (A2)', () => {
  beforeEach(() => localStorage.clear());

  it('keeps hidden task positions unchanged while moving visible tasks to the end', () => {
    const tasks = ['a', 'hidden-1', 'b', 'hidden-2', 'c'].map(task);
    const orderedIds = reorderVisibleTaskIds(tasks, ['a', 'b', 'c'], 'a', 'c', true);
    expect(orderedIds).toEqual(['b', 'hidden-1', 'c', 'hidden-2', 'a']);
    expect(orderedIds[1]).toBe(tasks[1].id);
    expect(orderedIds[3]).toBe(tasks[3].id);
  });

  it('supports moving a visible task to the first visible position', () => {
    const tasks = ['a', 'hidden', 'b', 'c'].map(task);
    expect(reorderVisibleTaskIds(tasks, ['a', 'b', 'c'], 'c', 'a', false))
      .toEqual(['c', 'hidden', 'a', 'b']);
  });

  it('persists the full new order for a page reload', () => {
    const storage = new TaskStorage();
    const tasks = ['a', 'hidden', 'b'].map(task);
    storage.saveTasks(tasks);
    const orderedIds = reorderVisibleTaskIds(tasks, ['a', 'b'], 'a', 'b', true);

    storage.reorderTasks(tasks, orderedIds);

    expect(new TaskStorage().loadTasks().map((entry) => entry.id))
      .toEqual(['b', 'hidden', 'a']);
  });
});
