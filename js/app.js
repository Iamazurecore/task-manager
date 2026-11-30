/* ========================================================
   app.js — Main application controller.
   Wires together storage, UI, and user interactions.
   Handles: task CRUD, filtering, search, drag & drop,
   theme toggling, keyboard shortcuts, and validation.
   ======================================================== */

const taskAppHelpers = typeof module !== 'undefined' && module.exports
  ? require('./utils.js')
  : { generateId, nowISO, nextRecurrenceDate, reorderVisibleTaskIds, debounce };
const taskAppValidation = typeof module !== 'undefined' && module.exports
  ? require('./validation.js')
  : { isValidDateOnly };

class TaskApp {
  constructor() {
    /* ---- Core dependencies ---- */
    this.storage = new TaskStorage();
    this.ui = new TaskUI();

    /* ---- Application state ---- */
    this.tasks = [];
    this.activeFilter = 'all';
    this.searchTerm = '';
    this.editingTaskId = null;
    // FEAT #9 (C5): IDs removed by the last delete or clear, so Undo can bring them back.
    this.lastDeletedIds = [];

    /* ---- Drag & Drop state ---- */
    this.dragSrcId = null;

    /* ---- Init ---- */
    this._loadData();
    this._bindEvents();
    this._applyTheme();
    this._render();

    /* ---- FEAT #11: optional accounts (guest mode if unavailable) ---- */
    this.auth = AuthService.fromConfig();
    // FEAT #13: cloud sync for signed-in users
    this.sync = new SyncService(this.auth.client, this.storage);
    this.account = new AccountPanel(this.auth, {
      onToggleTheme: () => this._toggleTheme(),
      notify: (message) => this.ui.showToast(message, 4000),
      sync: this.sync,
      onTasksReplaced: () => {
        this.tasks = this.storage.loadTasks();
        this._render();
      },
    });
  }

  /* ========================================================
     INITIALISATION
     ======================================================== */

  /** Loads persisted tasks from localStorage. */
  _loadData() {
    this.tasks = this.storage.loadTasks();
    // FEAT #9 (C5): permanently forget tasks deleted more than 30 days ago.
    this.storage.purgeTrash(30);
  }

  /** Reads the saved theme and applies it. */
  _applyTheme() {
    const theme = this.storage.loadTheme();
    this.ui.applyTheme(theme);
  }

  /* ========================================================
     EVENT BINDING
     ======================================================== */

  _bindEvents() {
    /* ---- Form submission (add / edit) ---- */
    document.getElementById('taskForm').addEventListener('submit', (e) => {
      e.preventDefault();
      this._handleFormSubmit();
    });

    /* ---- Cancel editing ---- */
    document.getElementById('cancelEditBtn').addEventListener('click', () => {
      this._cancelEdit();
    });

    /* ---- Theme toggle ---- */
    document.getElementById('themeToggle').addEventListener('click', () => {
      this._toggleTheme();
    });

    /* ---- Search (debounced) ---- */
    const searchInput = document.getElementById('searchInput');
    searchInput.addEventListener(
      'input',
      taskAppHelpers.debounce((e) => {
        this.searchTerm = e.target.value.trim().toLowerCase();
        this._render();
      }, 200)
    );

    /* ---- Filter buttons ---- */
    document.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeFilter = btn.dataset.filter;
        this.ui.setActiveFilterButton(this.activeFilter);
        this._render();
      });
    });

    /* ---- Clear completed tasks ---- */
    document.getElementById('clearCompletedBtn').addEventListener('click', () => {
      this._clearCompleted();
    });

    /* ---- Task list event delegation (toggle / edit / delete) ---- */
    document.getElementById('taskList').addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;

      const taskItem = actionEl.closest('.task-item');
      if (!taskItem) return;

      const taskId = taskItem.dataset.id;
      const action = actionEl.dataset.action;

      if (action === 'toggle') this._toggleTask(taskId);
      if (action === 'edit') this._startEdit(taskId);
      if (action === 'delete') this._deleteTask(taskId);
    });

    /* ---- Drag & Drop events (delegated to task list) ---- */
    this._bindDragAndDrop();

    /* ---- Keyboard shortcuts ---- */
    document.addEventListener('keydown', (e) => {
      this._handleKeyboard(e);
    });

    /* ---- Clear validation error as user types in title ---- */
    document.getElementById('taskTitle').addEventListener('input', () => {
      this.ui.clearFieldError(
        document.getElementById('taskTitle'),
        document.getElementById('titleError')
      );
    });

    document.getElementById('taskRecurrence').addEventListener('change', (e) => {
      document.getElementById('recurrenceIntervalField').hidden = e.target.value !== 'custom';
    });
  }

  /* ========================================================
     KEYBOARD SHORTCUTS
     ======================================================== */

  /**
   * Handles global keyboard shortcuts.
   * - Enter  → submit form (native, handled by form submit event)
   * - Escape → cancel editing
   * - Ctrl+F → focus search input
   */
  _handleKeyboard(e) {
    // Escape: cancel edit mode
    if (e.key === 'Escape' && this.editingTaskId) {
      e.preventDefault();
      this._cancelEdit();
      return;
    }

    // FEAT #9 (C5): Ctrl+Z undoes the last delete, unless the user is typing.
    if ((e.ctrlKey || e.metaKey) && e.key === 'z' && this.lastDeletedIds.length > 0) {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        this._undoDelete();
        return;
      }
    }

    // Ctrl+F: focus search
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
      const searchInput = document.getElementById('searchInput');
      if (document.activeElement !== searchInput) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
    }
  }

  /* ========================================================
     FORM HANDLING — ADD & EDIT
     ======================================================== */

  /** Reads the form fields and returns a plain data object. */
  _readForm() {
    return {
      title: document.getElementById('taskTitle').value.trim(),
      description: document.getElementById('taskDescription').value.trim(),
      priority: document.getElementById('taskPriority').value,
      dueDate: document.getElementById('taskDueDate').value,
      recurrence: document.getElementById('taskRecurrence').value,
      recurrenceInterval: Number(document.getElementById('recurrenceInterval').value),
    };
  }

  /** Validates the form; shows inline errors if invalid. */
  _validateForm(data) {
    const titleInput = document.getElementById('taskTitle');
    const titleError = document.getElementById('titleError');
    const priorityInput = document.getElementById('taskPriority');
    const priorityError = document.getElementById('priorityError');
    const dueDateInput = document.getElementById('taskDueDate');
    const dueDateError = document.getElementById('dueDateError');
    const recurrenceInput = document.getElementById('taskRecurrence');
    const recurrenceError = document.getElementById('recurrenceError');

    this.ui.clearFieldError(titleInput, titleError);
    this.ui.clearFieldError(priorityInput, priorityError);
    this.ui.clearFieldError(dueDateInput, dueDateError);
    this.ui.clearFieldError(recurrenceInput, recurrenceError);

    if (!data.title) {
      this.ui.showFieldError(titleInput, titleError, 'Please enter a task title.');
      titleInput.focus();
      return false;
    }

    if (data.title.length > 120) {
      this.ui.showFieldError(titleInput, titleError, 'Title must be 120 characters or fewer.');
      titleInput.focus();
      return false;
    }

    if (!['low', 'medium', 'high'].includes(data.priority)) {
      this.ui.showFieldError(priorityInput, priorityError, 'Please choose a valid priority.');
      priorityInput.focus();
      return false;
    }

    if (data.dueDate && !taskAppValidation.isValidDateOnly(data.dueDate)) {
      this.ui.showFieldError(dueDateInput, dueDateError, 'Please enter a valid due date.');
      dueDateInput.focus();
      return false;
    }

    if (!['none', 'daily', 'weekly', 'monthly', 'custom'].includes(data.recurrence)) {
      this.ui.showFieldError(recurrenceInput, recurrenceError, 'Please choose a valid repeat interval.');
      recurrenceInput.focus();
      return false;
    }

    if (data.recurrence !== 'none' && !data.dueDate) {
      this.ui.showFieldError(dueDateInput, dueDateError, 'Choose a due date for a repeating task.');
      dueDateInput.focus();
      return false;
    }

    if (data.recurrence === 'custom' &&
        (!Number.isInteger(data.recurrenceInterval) || data.recurrenceInterval < 1 || data.recurrenceInterval > 365)) {
      const intervalInput = document.getElementById('recurrenceInterval');
      this.ui.showFieldError(intervalInput, recurrenceError, 'Choose an interval from 1 to 365 days.');
      intervalInput.focus();
      return false;
    }

    return true;
  }

  /** Handles "Add task" or "Save changes" form submission. */
  _handleFormSubmit() {
    const data = this._readForm();

    if (!this._validateForm(data)) return;

    if (this.editingTaskId) {
      this._saveEdit(data);
    } else {
      this._addTask(data);
    }
  }

  /** Resets the form fields and any edit state. */
  _resetForm() {
    document.getElementById('taskForm').reset();
    document.getElementById('taskId').value = '';

    this.ui.clearFieldError(
      document.getElementById('taskTitle'),
      document.getElementById('titleError')
    );
    this.ui.clearFieldError(
      document.getElementById('taskPriority'),
      document.getElementById('priorityError')
    );
    this.ui.clearFieldError(
      document.getElementById('taskDueDate'),
      document.getElementById('dueDateError')
    );
    this.ui.clearFieldError(
      document.getElementById('taskRecurrence'),
      document.getElementById('recurrenceError')
    );
    this.ui.clearFieldError(
      document.getElementById('recurrenceInterval'),
      document.getElementById('recurrenceError')
    );
    document.getElementById('taskRecurrence').value = 'none';
    document.getElementById('recurrenceInterval').value = '1';
    document.getElementById('recurrenceIntervalField').hidden = true;

    document.getElementById('submitBtnLabel').textContent = 'Add task';
    document.getElementById('submitBtn')
      .querySelector('.btn__icon').textContent = '+';
    document.getElementById('cancelEditBtn').hidden = true;
  }

  /* ========================================================
     TASK CRUD
     ======================================================== */

  /** Creates and saves a new task. */
  _addTask(data) {
    const newTask = {
      id: taskAppHelpers.generateId(),
      title: data.title,
      description: data.description,
      priority: data.priority,
      dueDate: data.dueDate,
      completed: false,
      createdDate: taskAppHelpers.nowISO(),
      recurrence: data.recurrence,
      ...(data.recurrence === 'custom' ? { recurrenceInterval: data.recurrenceInterval } : {}),
      ...(data.recurrence === 'monthly'
        ? { recurrenceAnchorDay: Number(data.dueDate.slice(-2)) }
        : {}),
    };

    // FIX #3 (A1): stop here if the save failed, keeping what the user typed.
    if (!this._trySave(() => this.storage.addTask(this.tasks, newTask))) return;
    this._resetForm();
    this._render();

    // Play entrance animation for the newly added task
    requestAnimationFrame(() => {
      this.ui.animateTaskEnter(newTask.id);
    });

    this.ui.showToast('Task added.');
    document.getElementById('taskTitle').focus();
  }

  /**
   * FIX #3 (A1): runs a storage change and only accepts the new task list if it
   * was really saved. If saving fails, the list stays as it was and the user
   * sees a warning instead of a success message.
   * @param {Function} change - a call to a TaskStorage method that returns the new list
   * @returns {boolean} true if the change was saved
   */
  _trySave(change) {
    try {
      this.tasks = change();
      // FEAT #13: tell the cloud about the change (after a short pause).
      if (this.account) this.account.scheduleSync();
      return true;
    } catch (error) {
      this.ui.showToast(error.message, 6000);
      return false;
    }
  }

  /** Populates the form with the selected task's data for editing. */
  _startEdit(taskId) {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) return;

    this.editingTaskId = taskId;

    document.getElementById('taskId').value = taskId;
    document.getElementById('taskTitle').value = task.title;
    document.getElementById('taskDescription').value = task.description || '';
    document.getElementById('taskPriority').value = task.priority;
    document.getElementById('taskDueDate').value = task.dueDate || '';
    document.getElementById('taskRecurrence').value = task.recurrence || 'none';
    document.getElementById('recurrenceInterval').value = String(task.recurrenceInterval || 1);
    document.getElementById('recurrenceIntervalField').hidden = task.recurrence !== 'custom';

    document.getElementById('submitBtnLabel').textContent = 'Save changes';
    document.getElementById('submitBtn')
      .querySelector('.btn__icon').textContent = '✓';
    document.getElementById('cancelEditBtn').hidden = false;

    // Smooth scroll to form and focus title
    document.getElementById('taskTitle').scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('taskTitle').focus();
  }

  /** Saves edits to an existing task. */
  _saveEdit(data) {
    const taskId = this.editingTaskId;
    const existingTask = this.tasks.find((task) => task.id === taskId);

    // FIX #3 (A1): stop here if the save failed, keeping the form open with the edits.
    const saved = this._trySave(() =>
      this.storage.updateTask(this.tasks, taskId, {
        title: data.title,
        description: data.description,
        priority: data.priority,
        dueDate: data.dueDate,
        recurrence: data.recurrence,
        recurrenceInterval: data.recurrence === 'custom' ? data.recurrenceInterval : undefined,
        recurrenceAnchorDay: data.recurrence === 'monthly'
          ? existingTask && existingTask.dueDate === data.dueDate
            ? existingTask.recurrenceAnchorDay || Number(data.dueDate.slice(-2))
            : Number(data.dueDate.slice(-2))
          : undefined,
      })
    );
    if (!saved) return;

    this.editingTaskId = null;
    this._resetForm();
    this._render();

    this.ui.showToast('Task updated.');
  }

  /** Cancels edit mode and resets the form. */
  _cancelEdit() {
    this.editingTaskId = null;
    this._resetForm();
  }

  /**
   * Toggles a task's completed status.
   * @param {string} taskId
   */
  _toggleTask(taskId) {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) return;

    const completing = !task.completed;
    const recurring = completing && task.recurrence && task.recurrence !== 'none';
    const nextTask = recurring ? {
      ...task,
      id: taskAppHelpers.generateId(),
      dueDate: taskAppHelpers.nextRecurrenceDate(
        task.dueDate,
        task.recurrence,
        task.recurrenceInterval || 1,
        task.recurrenceAnchorDay
      ),
      recurrenceAnchorDay: task.recurrence === 'monthly'
        ? task.recurrenceAnchorDay || Number(task.dueDate.slice(-2))
        : undefined,
      completed: false,
      createdDate: taskAppHelpers.nowISO(),
      updatedAt: undefined,
    } : null;

    const saved = this._trySave(() => recurring
      ? this.storage.completeTask(this.tasks, taskId, nextTask)
      : this.storage.updateTask(this.tasks, taskId, { completed: completing })
    );
    if (!saved) {
      this._render();
      return;
    }

    this._render();
    this.ui.showToast(recurring
      ? 'Task completed; next occurrence added.'
      : task.completed ? 'Marked as active.' : 'Marked as complete.');
  }

  /**
   * Deletes a task with an exit animation.
   * @param {string} taskId
   */
  async _deleteTask(taskId) {
    // Play animation first, then remove from data
    await this.ui.animateTaskExit(taskId);
    // FIX #3 (A1): if the save failed, redraw the list so the task comes back.
    if (!this._trySave(() => this.storage.deleteTask(this.tasks, taskId))) {
      this._render();
      return;
    }

    // If we were editing this task, cancel the edit
    if (this.editingTaskId === taskId) {
      this.editingTaskId = null;
      this._resetForm();
    }

    this._render();
    // FEAT #9 (C5): offer Undo instead of deleting for good.
    this.lastDeletedIds = [taskId];
    this.ui.showToast('Task deleted.', 6000, { label: 'Undo', onClick: () => this._undoDelete() });
  }

  /** FEAT #9 (C5): restores the tasks removed by the last delete or clear. */
  _undoDelete() {
    const ids = this.lastDeletedIds;
    if (ids.length === 0) return;
    if (!this._trySave(() => this.storage.restoreTasks(this.tasks, ids))) return;
    this.lastDeletedIds = [];
    this._render();
    this.ui.showToast(`Restored ${ids.length} task${ids.length !== 1 ? 's' : ''}.`);
  }

  /** Removes all completed tasks after confirming. */
  _clearCompleted() {
    const completedCount = this.tasks.filter((t) => t.completed).length;

    if (completedCount === 0) {
      this.ui.showToast('No completed tasks to clear.');
      return;
    }

    // FEAT #9 (C5): the confirm() dialog was removed: clearing can now be undone,
    // which interrupts the user less than asking first.
    const completedIds = this.tasks.filter((t) => t.completed).map((t) => t.id);

    // FIX #3 (A1): stop here if the save failed, keeping the completed tasks.
    if (!this._trySave(() => this.storage.clearCompletedTasks(this.tasks))) return;
    this._render();
    this.lastDeletedIds = completedIds;
    this.ui.showToast(
      `Cleared ${completedCount} completed task${completedCount !== 1 ? 's' : ''}.`,
      6000,
      { label: 'Undo', onClick: () => this._undoDelete() }
    );
  }

  /* ========================================================
     FILTERING & SEARCH
     ======================================================== */

  /**
   * Returns a filtered + searched subset of this.tasks.
   * @returns {Array<Object>}
   */
  _getFilteredTasks() {
    let result = this.tasks;

    // Apply filter
    if (this.activeFilter === 'active') {
      result = result.filter((t) => !t.completed);
    } else if (this.activeFilter === 'completed') {
      result = result.filter((t) => t.completed);
    }

    // Apply search (against title + description)
    if (this.searchTerm) {
      const term = this.searchTerm;
      result = result.filter(
        (t) =>
          t.title.toLowerCase().includes(term) ||
          (t.description && t.description.toLowerCase().includes(term))
      );
    }

    return result;
  }

  /* ========================================================
     STATISTICS
     ======================================================== */

  /** Computes summary statistics from the full task list. */
  _computeStats() {
    const total = this.tasks.length;
    const completed = this.tasks.filter((t) => t.completed).length;
    const active = total - completed;
    const highPriority = this.tasks.filter((t) => t.priority === 'high').length;
    const percentComplete = total === 0 ? 0 : Math.round((completed / total) * 100);

    return { total, active, completed, highPriority, percentComplete };
  }

  /* ========================================================
     THEME
     ======================================================== */

  _toggleTheme() {
    const currentTheme = this.storage.loadTheme();
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    this.storage.saveTheme(newTheme);
    this.ui.applyTheme(newTheme);
  }

  /* ========================================================
     DRAG & DROP
     ======================================================== */

  _bindDragAndDrop() {
    const list = document.getElementById('taskList');

    list.addEventListener('dragstart', (e) => {
      const item = e.target.closest('.task-item');
      if (!item) return;
      this.dragSrcId = item.dataset.id;
      item.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      // Required for Firefox
      e.dataTransfer.setData('text/plain', this.dragSrcId);
    });

    list.addEventListener('dragend', (e) => {
      const item = e.target.closest('.task-item');
      if (item) item.classList.remove('is-dragging');
      // Clean up all drag-over indicators
      list.querySelectorAll('.is-drag-over').forEach((el) =>
        el.classList.remove('is-drag-over')
      );
    });

    list.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const overItem = e.target.closest('.task-item');
      if (!overItem || overItem.dataset.id === this.dragSrcId) return;

      // Highlight the drop target
      list.querySelectorAll('.is-drag-over').forEach((el) =>
        el.classList.remove('is-drag-over')
      );
      overItem.classList.add('is-drag-over');
    });

    list.addEventListener('dragleave', (e) => {
      const overItem = e.target.closest('.task-item');
      if (overItem) overItem.classList.remove('is-drag-over');
    });

    list.addEventListener('drop', (e) => {
      e.preventDefault();
      if (!this.dragSrcId) return;
      const visibleItems = [...list.querySelectorAll('.task-item')];
      const visibleIds = visibleItems.map(
        (el) => el.dataset.id
      );
      let overItem = e.target.closest('.task-item');
      let insertAfter = false;
      if (overItem && visibleIds.includes(overItem.dataset.id)) {
        const bounds = overItem.getBoundingClientRect();
        insertAfter = e.clientY >= bounds.top + bounds.height / 2;
      } else if (visibleItems.length > 0) {
        overItem = visibleItems[visibleItems.length - 1];
        insertAfter = true;
        for (const item of visibleItems) {
          const bounds = item.getBoundingClientRect();
          if (e.clientY < bounds.top + bounds.height / 2) {
            overItem = item;
            insertAfter = false;
            break;
          }
        }
      }
      if (!overItem) return;

      const orderedIds = taskAppHelpers.reorderVisibleTaskIds(
        this.tasks,
        visibleIds,
        this.dragSrcId,
        overItem.dataset.id,
        insertAfter
      );
      if (!orderedIds) return;

      // FIX #3 (A1): if the save failed, redraw the list in its old order.
      const saved = this._trySave(() => this.storage.reorderTasks(this.tasks, orderedIds));

      overItem.classList.remove('is-drag-over');
      if (!saved) {
        this._render();
        return;
      }
      this._render();
      this.ui.showToast('Task order saved.');
    });
  }

  /* ========================================================
     RENDER
     ======================================================== */

  /**
   * Master render method — updates stats, filter counts,
   * and the task list in a single pass.
   */
  _render() {
    const filteredTasks = this._getFilteredTasks();
    const stats = this._computeStats();

    this.ui.renderStats(stats);
    this.ui.setActiveFilterButton(this.activeFilter);
    this.ui.renderTasks(filteredTasks, {
      activeFilter: this.activeFilter,
      searchTerm: this.searchTerm,
    });
  }
}

/* ========================================================
   Bootstrap the app on DOMContentLoaded
   ======================================================== */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TaskApp };
} else {
  document.addEventListener('DOMContentLoaded', () => {
    window.app = new TaskApp();
  });
}
