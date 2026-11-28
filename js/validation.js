/* ========================================================
   validation.js — Validation for persisted task data.
   ======================================================== */

const TASK_PRIORITIES = ['low', 'medium', 'high'];
const TASK_RECURRENCES = ['none', 'daily', 'weekly', 'monthly', 'custom'];

function isValidDateOnly(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= daysInMonth[month - 1];
}

function validateTask(task) {
  if (!task || typeof task !== 'object' || Array.isArray(task)) {
    return { valid: false, error: 'Task must be an object.' };
  }
  if (typeof task.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(task.id)) {
    return { valid: false, error: 'Task ID is missing or invalid.' };
  }
  if (typeof task.title !== 'string' || !task.title.trim() || task.title.length > 120) {
    return { valid: false, error: 'Task title is missing or too long.' };
  }
  if (task.description !== undefined &&
      (typeof task.description !== 'string' || task.description.length > 500)) {
    return { valid: false, error: 'Task description is invalid.' };
  }
  if (!TASK_PRIORITIES.includes(task.priority)) {
    return { valid: false, error: 'Task priority is invalid.' };
  }
  if (task.dueDate !== undefined &&
      (typeof task.dueDate !== 'string' || (task.dueDate !== '' && !isValidDateOnly(task.dueDate)))) {
    return { valid: false, error: 'Task due date is invalid.' };
  }
  if (typeof task.completed !== 'boolean') {
    return { valid: false, error: 'Task completion status is invalid.' };
  }
  if (typeof task.createdDate !== 'string' || Number.isNaN(Date.parse(task.createdDate))) {
    return { valid: false, error: 'Task creation date is invalid.' };
  }

  const recurrence = task.recurrence === undefined ? 'none' : task.recurrence;
  if (!TASK_RECURRENCES.includes(recurrence)) {
    return { valid: false, error: 'Task recurrence is invalid.' };
  }
  if (recurrence !== 'none' && !task.dueDate) {
    return { valid: false, error: 'Recurring tasks must have a due date.' };
  }
  if (recurrence === 'custom' &&
      (!Number.isInteger(task.recurrenceInterval) || task.recurrenceInterval < 1 || task.recurrenceInterval > 365)) {
    return { valid: false, error: 'Custom recurrence interval must be between 1 and 365 days.' };
  }
  if (task.recurrenceAnchorDay !== undefined &&
      (!Number.isInteger(task.recurrenceAnchorDay) || task.recurrenceAnchorDay < 1 || task.recurrenceAnchorDay > 31)) {
    return { valid: false, error: 'Monthly recurrence anchor day is invalid.' };
  }

  return { valid: true, error: null };
}

function validateTaskList(tasks) {
  if (!Array.isArray(tasks)) {
    return { valid: false, errors: ['Task data must be an array.'] };
  }

  const ids = new Set();
  const errors = [];
  tasks.forEach((task, index) => {
    const result = validateTask(task);
    if (!result.valid) {
      errors.push(`Task at position ${index + 1}: ${result.error}`);
    } else if (ids.has(task.id)) {
      errors.push(`Task at position ${index + 1}: duplicate task ID.`);
    } else {
      ids.add(task.id);
    }
  });
  return { valid: errors.length === 0, errors };
}

const taskValidationApi = {
  TASK_PRIORITIES,
  TASK_RECURRENCES,
  isValidDateOnly,
  validateTask,
  validateTaskList,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = taskValidationApi;
} else if (typeof window !== 'undefined') {
  window.TaskValidation = taskValidationApi;
}
