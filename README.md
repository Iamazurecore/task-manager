# Taskline — Interactive Task Manager

A production-ready task manager that runs entirely in your browser. No backend, no database — your tasks live in this device's `localStorage`.

---

## Quick start

1. Download or clone this folder.
2. Open `index.html` in any modern browser.
3. Start adding tasks.

No build step, no `npm install`, no server required.

---

## Features

### Task management
- **Add** tasks with a title, description, priority, and due date
- **Edit** any task in-place — the form switches to edit mode
- **Delete** tasks with an animated removal
- **Toggle** completion status with the checkbox
- **Repeat** tasks daily, weekly, monthly, or every custom number of days; completing one creates its next occurrence
- **Clear completed** removes all finished tasks at once
- **Validation** prevents empty-title submissions with an inline error message

### Filtering & search
- Filter by **All**, **Active**, or **Completed**
- **Live search** across title and description, compatible with all filters
- Filter buttons show a live task count

### Statistics dashboard
- **Total**, **Active**, **Completed**, and **High-priority** counters
- **Completion ring** — animated circular progress indicator showing the percentage done

### Drag & drop
- Reorder tasks by dragging them up or down the list
- Reordering with a filter or search keeps hidden tasks in their existing positions
- Order persists across page reloads via `localStorage`

### Dark / Light mode
- Toggle between themes with the button in the top-right corner
- Preference is saved and restored on next visit

### Keyboard shortcuts
| Shortcut | Action |
|---|---|
| `Enter` | Submit the add / edit form |
| `Escape` | Cancel editing and reset the form |
| `Ctrl` + `F` | Focus the search input |

### Responsive design
- Mobile-first layout
- Tablet and desktop breakpoints
- Touch-friendly tap targets

---

## File structure

```
week2-task-manager/
│
├── index.html          # App shell and markup
│
├── css/
│   ├── theme.css       # Color tokens for light and dark themes
│   └── style.css       # Layout, typography, components, animations
│
├── js/
│   ├── utils.js        # Stateless helper functions (IDs, dates, escaping…)
│   ├── storage.js      # TaskStorage class — all localStorage operations
│   ├── ui.js           # TaskUI class — all DOM rendering
│   └── app.js          # TaskApp class — main controller (events, state, CRUD)
│
├── README.md
└── .gitignore
```

---

## Data model

Each task is stored as a plain JSON object:

```json
{
  "id":          "task_1718000000000_abc1234",
  "title":       "Review pull request",
  "description": "Check the auth branch before standup",
  "priority":    "high",
  "dueDate":     "2026-06-20",
  "recurrence":  { "frequency": "monthly", "dayOfMonth": 20 },
  "completed":   false,
  "createdDate": "2026-06-16T08:30:00.000Z"
}
```

Tasks are stored under the key `taskline_tasks` in a versioned object (`{ "version": 2, "tasks": [...] }`). Existing unversioned task arrays are migrated automatically when loaded, so saved tasks remain available after the recurring-task model change. The selected theme is stored under `taskline_theme`.

---

## Architecture overview

| Module | Responsibility |
|---|---|
| `utils.js` | Pure functions with no side-effects: `generateId`, `formatDate`, `isOverdue`, `escapeHTML`, `debounce`, etc. Loaded first, no dependencies. |
| `storage.js` | `TaskStorage` class wraps every `localStorage` read/write. All methods return updated state so the caller always has the latest truth. |
| `ui.js` | `TaskUI` class owns all DOM mutations: rendering the task list, updating the stats dashboard, showing toasts, applying themes, and managing validation feedback. |
| `app.js` | `TaskApp` class is the orchestrator. It holds `this.tasks` (the in-memory task array) and `this.activeFilter` / `this.searchTerm` state, binds all events, and calls `_render()` after any mutation. |

---

## Install on your phone (PWA)

Taskline can be added to a phone's home screen and opens full screen like an app. It also works offline: tasks are saved on the device and sync when you are back online (if signed in).

The app must be opened from its HTTPS address (for example GitHub Pages), not as a file, for this to work.

**Android (Chrome, Edge, Samsung Internet)**
1. Open the Taskline link.
2. Tap the **Install** button at the top of the page (or the browser menu, then **Install app**).
3. Taskline appears with your other apps.

**iPhone / iPad (Safari)**
Apple does not offer an install button, so the app shows a short tip instead:
1. Open the Taskline link in **Safari**.
2. Tap the **Share** button (the square with an arrow).
3. Scroll down and tap **Add to Home Screen**, then **Add**.
4. Open Taskline from the new icon on your home screen.

**For developers:** the offline cache is in `sw.js`. If you add, rename or remove a file the app loads, add it to `APP_SHELL` and bump `CACHE_VERSION`, otherwise phones keep the old files. The tests in `tests/pwa.test.js` fail if a file in `APP_SHELL` is missing or a script in `index.html` is not listed.

## Browser compatibility

Tested in Chrome 120+, Firefox 122+, Safari 17+, Edge 120+.

Uses: ES6 classes, `const`/`let`, template literals, `async`/`await`, `Array` methods, CSS custom properties, `localStorage`.

---

## License

MIT — free to use and modify.
