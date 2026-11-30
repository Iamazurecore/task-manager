/* ========================================================
   utils.js — Generic helper functions used across the app
   ======================================================== */

/**
 * Generates a reasonably unique ID for a task.
 * Combines the current timestamp with a random suffix.
 * @returns {string} Unique identifier
 */
function generateId() {
  return `task_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Returns the current date/time as an ISO string.
 * @returns {string}
 */
function nowISO() {
  return new Date().toISOString();
}

/**
 * Escapes HTML special characters to prevent XSS when
 * inserting user-provided text into the DOM via innerHTML.
 * @param {string} str
 * @returns {string}
 */
function escapeHTML(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * FIX #7 (A4): reads a date-only string ("2026-11-21") as that calendar day
 * in the user's own time zone. `new Date("2026-11-21")` reads it as midnight
 * UTC instead, which is still the previous day anywhere behind UTC.
 * Full timestamps (with a time part) are passed to Date unchanged.
 * @param {string} value
 * @returns {Date}
 */
function parseLocalDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return new Date(value);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/**
 * Formats an ISO date string (YYYY-MM-DD or full ISO) into
 * a short human-readable date, e.g. "12 Jun 2026".
 * @param {string} isoString
 * @returns {string}
 */
function formatDate(isoString) {
  if (!isoString) return '';
  // FIX #7 (A4): was `new Date(isoString)`, which shifted the day behind UTC.
  const date = parseLocalDate(isoString);
  if (isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Formats an ISO timestamp into a short date for "Created" labels.
 * @param {string} isoString
 * @returns {string}
 */
function formatCreatedDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Checks whether a given due date (YYYY-MM-DD) is in the past
 * relative to today (ignoring time of day).
 * @param {string} dueDate - Date string in YYYY-MM-DD format
 * @returns {boolean}
 */
function isOverdue(dueDate) {
  if (!dueDate) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  // FIX #7 (A4): was `new Date(dueDate)`, so "today" counted as overdue behind UTC.
  const due = parseLocalDate(dueDate);
  due.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime();
}

/**
 * Debounces a function call, delaying execution until after
 * `delay` milliseconds have elapsed since the last invocation.
 * @param {Function} fn
 * @param {number} delay
 * @returns {Function}
 */
function debounce(fn, delay) {
  let timeoutId;
  return function debounced(...args) {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn.apply(this, args), delay);
  };
}

/**
 * Capitalizes the first letter of a string.
 * @param {string} str
 * @returns {string}
 */
function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Clamps a number between a minimum and maximum value.
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/**
 * Reorders the visible IDs in the full task order, preserving hidden slots.
 * @param {Array<Object>} tasks
 * @param {Array<string>} visibleIds
 * @param {string} sourceId
 * @param {string} targetId
 * @param {boolean} insertAfter
 * @returns {Array<string>|null}
 */
function reorderVisibleTaskIds(tasks, visibleIds, sourceId, targetId, insertAfter) {
  if (sourceId === targetId || !visibleIds.includes(sourceId) || !visibleIds.includes(targetId)) {
    return null;
  }

  const reorderedVisibleIds = visibleIds.slice();
  reorderedVisibleIds.splice(reorderedVisibleIds.indexOf(sourceId), 1);
  const targetIndex = reorderedVisibleIds.indexOf(targetId);
  reorderedVisibleIds.splice(targetIndex + (insertAfter ? 1 : 0), 0, sourceId);

  const visibleSet = new Set(visibleIds);
  const orderedIds = tasks.map((task) => task.id);
  const visiblePositions = [];
  orderedIds.forEach((id, index) => {
    if (visibleSet.has(id)) visiblePositions.push(index);
  });
  visiblePositions.forEach((position, index) => {
    orderedIds[position] = reorderedVisibleIds[index];
  });
  return orderedIds;
}

/**
 * Computes a recurring task's next date using calendar-day arithmetic.
 * Monthly dates are clamped while preserving their original day when supplied.
 * @param {string} dueDate
 * @param {string} recurrence
 * @param {number} interval
 * @param {number|null} monthlyAnchorDay
 * @returns {string}
 */
function nextRecurrenceDate(dueDate, recurrence, interval = 1, monthlyAnchorDay = null) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate || '');
  if (!match) throw new TypeError('A recurring task needs a valid due date.');

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month || parsed.getUTCDate() !== day) {
    throw new TypeError('A recurring task needs a valid due date.');
  }

  if (recurrence === 'monthly') {
    const nextYear = year + Math.floor((month + 1) / 12);
    const nextMonth = (month + 1) % 12;
    const lastDay = new Date(Date.UTC(nextYear, nextMonth + 1, 0)).getUTCDate();
    const anchorDay = Number.isInteger(monthlyAnchorDay) && monthlyAnchorDay >= 1 && monthlyAnchorDay <= 31
      ? monthlyAnchorDay
      : day;
    return `${String(nextYear).padStart(4, '0')}-${String(nextMonth + 1).padStart(2, '0')}-${String(Math.min(anchorDay, lastDay)).padStart(2, '0')}`;
  }

  const days = recurrence === 'daily' ? 1 : recurrence === 'weekly' ? 7 : interval;
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    throw new TypeError('Recurrence interval must be between 1 and 365 days.');
  }
  const next = new Date(Date.UTC(year, month, day + days));
  return `${String(next.getUTCFullYear()).padStart(4, '0')}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

/* Lets the automated tests load this file in Node. Browsers skip this block. */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    generateId,
    nowISO,
    escapeHTML,
    parseLocalDate,
    formatDate,
    formatCreatedDate,
    isOverdue,
    debounce,
    capitalize,
    clamp,
    reorderVisibleTaskIds,
    nextRecurrenceDate,
  };
}
