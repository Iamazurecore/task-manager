/* ========================================================
   validation.js — Validation for persisted task data.
   ======================================================== */

const TASK_PRIORITIES = ['low', 'medium', 'high'];
// Recurrence uses the B1 format from Lahari's branch: null, or
// { frequency: 'daily' | 'weekly' | 'monthly' | 'custom', intervalDays?, dayOfMonth? }.
const TASK_RECURRENCES = ['daily', 'weekly', 'monthly', 'custom'];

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

// Lint fix (issue #25): validateTask had an ESLint complexity of 33. Each check
// is now a named rule in a list, checked in the same order with the same
// messages. The first rule that fails gives the error.
const isWholeNumberBetween = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const isOptionalString = (value, maxLength) =>
  value === undefined || (typeof value === 'string' && value.length <= maxLength);

const TASK_RULES = [
  [(t) => typeof t.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(t.id), 'Task ID is missing or invalid.'],
  [(t) => typeof t.title === 'string' && t.title.trim() !== '' && t.title.length <= 120, 'Task title is missing or too long.'],
  [(t) => isOptionalString(t.description, 500), 'Task description is invalid.'],
  [(t) => TASK_PRIORITIES.includes(t.priority), 'Task priority is invalid.'],
  [(t) => isOptionalString(t.dueDate, 10) && (!t.dueDate || isValidDateOnly(t.dueDate)), 'Task due date is invalid.'],
  [(t) => typeof t.completed === 'boolean', 'Task completion status is invalid.'],
  [(t) => typeof t.createdDate === 'string' && !Number.isNaN(Date.parse(t.createdDate)), 'Task creation date is invalid.'],
];

// Recurrence uses Lahari's B1 format. A missing due date is allowed: the form
// already requires one, and the B1 code simply does not repeat such a task.
// Rejecting it on load would hide the task from the user.
const RECURRENCE_RULES = [
  [(r) => typeof r === 'object' && !Array.isArray(r) && TASK_RECURRENCES.includes(r.frequency), 'Task recurrence is invalid.'],
  [(r) => r.frequency !== 'custom' || isWholeNumberBetween(r.intervalDays, 1, 3650), 'Custom recurrence interval must be between 1 and 3650 days.'],
  [(r) => r.dayOfMonth === undefined || isWholeNumberBetween(r.dayOfMonth, 1, 31), 'Monthly recurrence day is invalid.'],
];

/** @returns {string|null} the error of the first rule that fails, or null */
function firstBrokenRule(rules, value) {
  const broken = rules.find(([passes]) => !passes(value));
  return broken ? broken[1] : null;
}

function validateTask(task) {
  if (!task || typeof task !== 'object' || Array.isArray(task)) {
    return { valid: false, error: 'Task must be an object.' };
  }
  const hasRecurrence = task.recurrence !== undefined && task.recurrence !== null;
  const error = firstBrokenRule(TASK_RULES, task) ||
    (hasRecurrence ? firstBrokenRule(RECURRENCE_RULES, task.recurrence) : null);
  return error ? { valid: false, error } : { valid: true, error: null };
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
