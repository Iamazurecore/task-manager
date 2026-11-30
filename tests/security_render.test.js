import { describe, it, expect } from 'vitest';
import uiModule from '../js/ui.js';

const { TaskUI } = uiModule;

describe('safe task rendering (A5)', () => {
  it('renders malicious priority, title, and description as text', () => {
    const ui = Object.create(TaskUI.prototype);
    const maliciousPriority = '"><img src=x onerror=alert(1)>';
    const item = ui.buildTaskElement({
      id: 'safe_id',
      title: '<img src=x onerror=alert(1)>',
      description: '<script>run()</script>',
      priority: maliciousPriority,
      dueDate: '',
      completed: false,
      createdDate: '2026-11-10T09:00:00.000Z',
    });

    expect(item.querySelector('img, script')).toBeNull();
    expect(item.querySelector('.task-item__title').textContent).toBe('<img src=x onerror=alert(1)>');
    expect(item.querySelector('.task-item__description').textContent).toBe('<script>run()</script>');
    expect(item.querySelector('.task-item__meta .badge').textContent).toBe(maliciousPriority);
    expect(item.dataset.priority).toBe('');
    expect(item.querySelector('.task-item__meta .badge').classList.contains('badge--invalid')).toBe(true);
  });
});
