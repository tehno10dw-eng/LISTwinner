/* ==========================================================================
   Тик-Так — события, действия, таймеры и запуск приложения
   ========================================================================== */
'use strict';

const darkMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
let audioCtx = null;
let pomoTickHandle = null;
let reminderHandle = null;
let weekSlotDrag = null;
let suppressWeekSlotClick = false;
let suppressWeekSlotClickTimer = null;

/* ==========================================================================
   Тема
   ========================================================================== */
function currentThemePref() {
  if (state && state.settings) return state.settings.theme;
  return authThemePref();
}

function resolvedTheme() {
  const pref = currentThemePref();
  if (pref === 'light' || pref === 'dark') return pref;
  return darkMedia && darkMedia.matches ? 'dark' : 'light';
}

function applyTheme() {
  const theme = resolvedTheme();
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0c101b' : '#f3f5fa');
}

function setTheme(theme) {
  if (!['light', 'dark', 'system'].includes(theme)) return;
  if (state) {
    state.settings.theme = theme;
    saveState();
  } else {
    setAuthThemePref(theme);
  }
  applyTheme();
  if (!state) {
    updateAuthThemeButton();
    return;
  }
  updateTopbar();
  if (ui.modal && ui.modal.type === 'settings') {
    els.modalRoot.querySelectorAll('.theme-option').forEach(btn => {
      const isActive = btn.dataset.theme === theme;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }
}

function toggleTheme() {
  setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark');
}

/* ==========================================================================
   Навигация
   ========================================================================== */
function syncCalendarToDate(dateStr) {
  const d = parseDate(dateStr);
  ui.selectedDate = dateStr;
  ui.calendarMonth = d.getMonth();
  ui.calendarYear = d.getFullYear();
}

function goTo(view) {
  ui.current = view;
  ui.quickDraft = '';
  ui.shoppingDraft = '';
  ui.searchQuery = '';
  ui.showCompletedToday = false;
  els.searchInput.value = '';
  if (view.type === 'calendar') syncCalendarToDate(todayStr());
  if (view.type === 'all' && !ALL_FILTERS[ui.allFilter]) ui.allFilter = 'all';
  closeSidebar();
  renderAll();
  els.main.scrollTop = 0;
}

function openSidebar() {
  ui.sidebarOpen = true;
  els.sidebar.classList.add('open');
  els.sidebarOverlay.classList.add('visible');
}

function closeSidebar() {
  ui.sidebarOpen = false;
  els.sidebar.classList.remove('open');
  els.sidebarOverlay.classList.remove('visible');
}

/* ==========================================================================
   Поиск
   ========================================================================== */
function handleSearchInput(value) {
  ui.searchQuery = value;
  renderMain();
  els.main.scrollTop = 0;
}

function clearSearch(focusInput = true) {
  ui.searchQuery = '';
  els.searchInput.value = '';
  renderAll();
  if (focusInput) els.searchInput.focus();
}

/* ==========================================================================
   Создание и изменение задач
   ========================================================================== */
function nextOrderForList(listId) {
  const orders = state.tasks.filter(task => task.listId === listId).map(task => Number(task.order) || 0);
  return (orders.length ? Math.min(...orders) : 0) - 10;
}

function defaultsForNewTask(extra = {}) {
  let listId = 'inbox';
  let dueDate = null;
  if (ui.current.type === 'list') listId = ui.current.id;
  else if (ui.current.type === 'today') dueDate = todayStr();
  else if (ui.current.type === 'upcoming') dueDate = addDays(todayStr(), 1);
  else if (ui.current.type === 'calendar') dueDate = ui.selectedDate;
  if (extra.listId) listId = extra.listId;
  if (extra.date) dueDate = extra.date;
  const dueTime = isTimeStr(extra.dueTime) ? extra.dueTime : null;
  let dueEndTime = isTimeStr(extra.dueEndTime) ? extra.dueEndTime : null;
  if (!dueTime || !dueEndTime || dueEndTime <= dueTime) dueEndTime = null;
  return { listId, dueDate, dueTime, dueEndTime };
}

function addedToastMessage(task) {
  if (task.dueDate) {
    const delta = diffDays(task.dueDate, todayStr());
    if (delta === 0) return 'Задача добавлена на сегодня';
    if (delta === 1) return 'Задача добавлена на завтра';
    return `Задача добавлена на ${formatDateShort(task.dueDate, true)}`;
  }
  const list = getList(task.listId);
  return list.id === 'inbox' ? 'Задача добавлена во «Входящие»' : `Задача добавлена в список «${list.name}»`;
}

function completeTask(id) {
  const task = findTask(id);
  if (!task || task.completed) return;

  task.completed = true;
  task.completedAt = new Date().toISOString();

  let nextTask = null;
  if (task.recurrence && task.recurrence !== 'none') {
    const base = task.dueDate || todayStr();
    const nextDate = nextOccurrence(base, task.recurrence);
    nextTask = {
      ...task,
      id: uid('t'),
      dueDate: nextDate,
      completed: false,
      completedAt: null,
      createdAt: new Date().toISOString(),
      order: nextOrderForList(task.listId),
      reminderFired: false,
      pomodoros: 0,
      subtasks: task.subtasks.map(s => ({ id: uid('s'), title: s.title, done: false }))
    };
    state.tasks.push(nextTask);
  }

  saveState();
  renderAll();

  const stats = getTodayStats();
  const undo = () => {
    task.completed = false;
    task.completedAt = null;
    if (nextTask) {
      const index = state.tasks.findIndex(item => item.id === nextTask.id);
      if (index >= 0) state.tasks.splice(index, 1);
    }
    saveState();
    renderAll();
  };

  if (nextTask) {
    showToast(`Готово! Следующая задача — ${formatRelativeDay(nextTask.dueDate).toLowerCase()}`, {
      type: 'success', actionLabel: 'Отменить', onAction: undo, duration: 5800
    });
  } else if (ui.current.type === 'today' && !isSearchActive() && stats.remaining === 0 && stats.done > 0) {
    showToast('Все задачи на сегодня выполнены! Отличная работа.', {
      type: 'success', actionLabel: 'Отменить', onAction: undo, duration: 5800
    });
  } else {
    showToast('Задача выполнена', { type: 'success', actionLabel: 'Отменить', onAction: undo });
  }
}

function restoreTask(id) {
  const task = findTask(id);
  if (!task || !task.completed) return;
  const prev = { completedAt: task.completedAt, order: task.order };
  task.completed = false;
  task.completedAt = null;
  task.reminderFired = false;
  task.order = nextOrderForList(task.listId);
  saveState();
  renderAll();
  showToast('Задача возвращена в активные', {
    type: 'default', actionLabel: 'Отменить', onAction: () => {
      task.completed = true;
      task.completedAt = prev.completedAt || new Date().toISOString();
      task.order = prev.order;
      saveState();
      renderAll();
    }
  });
}

function deleteTask(id) {
  const index = state.tasks.findIndex(task => task.id === id);
  if (index < 0) return;
  const [removed] = state.tasks.splice(index, 1);
  saveState();
  renderAll();
  showToast('Задача удалена', {
    actionLabel: 'Отменить', duration: 5200, onAction: () => {
      if (findTask(removed.id)) return;
      state.tasks.splice(Math.min(index, state.tasks.length), 0, removed);
      saveState();
      renderAll();
    }
  });
}

function requestClearCompleted() {
  const completed = state.tasks.filter(task => task.completed);
  if (!completed.length) return;
  openConfirm({
    title: 'Очистить выполненные задачи?',
    message: `Будет удалено ${pluralTasks(completed.length)}. Их можно будет вернуть только сразу после очистки — кнопкой «Отменить» в уведомлении.`,
    confirmLabel: 'Очистить',
    danger: true,
    iconName: 'trash',
    onConfirm: () => {
      const cleared = state.tasks.filter(task => task.completed);
      if (!cleared.length) return;
      state.tasks = state.tasks.filter(task => !task.completed);
      saveState();
      renderAll();
      showToast(`Очищено: ${pluralTasks(cleared.length)}`, {
        type: 'success', actionLabel: 'Отменить', duration: 6500, onAction: () => {
          const existing = new Set(state.tasks.map(task => task.id));
          cleared.forEach(task => { if (!existing.has(task.id)) state.tasks.push(task); });
          saveState();
          renderAll();
        }
      });
    }
  });
}

/* ==========================================================================
   Быстрое добавление
   ========================================================================== */
function refreshQuickPreview() {
  const preview = document.getElementById('quickPreview');
  const submit = document.getElementById('quickAddSubmit');
  const text = ui.quickDraft;
  if (preview) preview.innerHTML = quickPreviewHtml(text, quickAddContext());
  if (submit) submit.disabled = !text.trim();
}

function handleQuickAddSubmit() {
  const input = document.getElementById('quickAddInput');
  const raw = (input ? input.value : ui.quickDraft).trim();
  if (!raw) return;
  const ctx = quickAddContext();
  const parsed = parseQuickAdd(raw, ctx);
  const title = (parsed.title || 'Новая задача').trim().slice(0, 300);
  const listId = state.lists.some(list => list.id === parsed.listId) ? parsed.listId : ctx.listId;
  let dueDate = parsed.dueDate || null;
  let dueTime = parsed.dueTime || null;
  let dueEndTime = parsed.dueEndTime || null;
  if (dueTime && !dueDate) dueDate = todayStr();
  if (!dueDate) {
    dueTime = null;
    dueEndTime = null;
  }
  if (!dueTime || !dueEndTime || dueEndTime <= dueTime) dueEndTime = null;

  const task = {
    id: uid('t'),
    title,
    notes: '',
    listId,
    dueDate,
    dueTime,
    dueEndTime,
    priority: parsed.priority || 0,
    completed: false,
    completedAt: null,
    createdAt: new Date().toISOString(),
    order: nextOrderForList(listId),
    recurrence: 'none',
    reminder: 'none',
    reminderFired: false,
    subtasks: [],
    pomodoros: 0
  };
  state.tasks.push(task);
  saveState();
  ui.quickDraft = '';
  ui.focusAfterRender = '#quickAddInput';
  renderAll();
  showToast(addedToastMessage(task), { type: 'success', duration: 3200 });
}

/* ==========================================================================
   К покупке — добавление, отметка и удаление товаров
   ========================================================================== */
function handleShoppingAddSubmit() {
  const input = document.getElementById('shoppingInput');
  if (!input) return;
  const title = input.value.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title) {
    input.focus();
    return;
  }
  if (!Array.isArray(state.shopping)) state.shopping = [];
  state.shopping.push({
    id: uid('sh'),
    title,
    done: false,
    createdAt: new Date().toISOString()
  });
  saveState();
  ui.shoppingDraft = '';
  ui.focusAfterRender = '#shoppingInput';
  renderAll();
}

function findShoppingItem(id) {
  return (Array.isArray(state.shopping) ? state.shopping : []).find(item => item.id === id) || null;
}

function toggleShoppingItem(id) {
  const item = findShoppingItem(id);
  if (!item) return;
  item.done = !item.done;
  saveState();
  renderAll();
}

function removeShoppingItem(id) {
  if (!Array.isArray(state.shopping)) return;
  const before = state.shopping.length;
  state.shopping = state.shopping.filter(item => item.id !== id);
  if (state.shopping.length === before) return;
  saveState();
  renderAll();
}

function clearBoughtShopping() {
  if (!Array.isArray(state.shopping)) return;
  const before = state.shopping.length;
  state.shopping = state.shopping.filter(item => !item.done);
  if (state.shopping.length === before) return;
  saveState();
  renderAll();
  showToast('Купленные товары убраны из списка', { type: 'success', duration: 2800 });
}

/* ==========================================================================
   Редактор задачи
   ========================================================================== */
function setEditorPriority(value) {
  if (!ui.modal || ui.modal.type !== 'editor') return;
  const priority = [0, 1, 2, 3].includes(value) ? value : 0;
  ui.modal.draft.priority = priority;
  els.modalRoot.querySelectorAll('[data-editor-priority]').forEach(btn => {
    const active = Number(btn.dataset.editorPriority) === priority;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function syncEditorReminder() {
  const dateEl = document.getElementById('editorDate');
  const timeEl = document.getElementById('editorTime');
  const remEl = document.getElementById('editorReminder');
  const hintEl = document.getElementById('reminderHint');
  if (!dateEl || !timeEl || !remEl) return;
  const enabled = !!(dateEl.value && timeEl.value);
  remEl.disabled = !enabled;
  if (!enabled) remEl.value = 'none';
  if (hintEl) {
    hintEl.innerHTML = `${icon('info')}<span>${enabled
      ? 'Напоминание сработает, пока приложение открыто в браузере.'
      : 'Чтобы включить напоминание, укажите дату и время.'}</span>`;
  }
}

function applyEditorQuickDate(kind) {
  const dateEl = document.getElementById('editorDate');
  if (!dateEl) return;
  const t = todayStr();
  if (kind === 'today') dateEl.value = t;
  else if (kind === 'tomorrow') dateEl.value = addDays(t, 1);
  else if (kind === 'week') dateEl.value = addDays(t, 7);
  else if (kind === 'clear') {
    dateEl.value = '';
    const timeEl = document.getElementById('editorTime');
    const endEl = document.getElementById('editorEndTime');
    if (timeEl) timeEl.value = '';
    if (endEl) endEl.value = '';
    const recEl = document.getElementById('editorRecurrence');
    if (recEl) recEl.value = 'none';
    clearEditorTimeError();
  }
  syncEditorReminder();
}

function addSubtaskFromInput() {
  if (!ui.modal || ui.modal.type !== 'editor') return;
  const input = document.getElementById('subtaskInput');
  if (!input) return;
  const title = input.value.trim().slice(0, 200);
  if (!title) { input.focus(); return; }
  ui.modal.draft.subtasks.push({ id: uid('s'), title, done: false });
  refreshEditorSubtasks(true);
}

function toggleSubtask(id) {
  if (!ui.modal || ui.modal.type !== 'editor') return;
  const subtask = ui.modal.draft.subtasks.find(s => s.id === id);
  if (!subtask) return;
  subtask.done = !subtask.done;
  refreshEditorSubtasks(false);
}

function removeSubtask(id) {
  if (!ui.modal || ui.modal.type !== 'editor') return;
  ui.modal.draft.subtasks = ui.modal.draft.subtasks.filter(s => s.id !== id);
  refreshEditorSubtasks(false);
}

function clearEditorTimeError() {
  const timeEl = document.getElementById('editorTime');
  const endEl = document.getElementById('editorEndTime');
  const errEl = document.getElementById('timeRangeError');
  if (timeEl) timeEl.classList.remove('invalid');
  if (endEl) endEl.classList.remove('invalid');
  if (errEl) errEl.textContent = '';
}

function showEditorTimeError(message, focusEl) {
  const timeEl = document.getElementById('editorTime');
  const endEl = document.getElementById('editorEndTime');
  const errEl = document.getElementById('timeRangeError');
  if (timeEl) timeEl.classList.remove('invalid');
  if (endEl) endEl.classList.remove('invalid');
  if (focusEl) {
    focusEl.classList.add('invalid');
    focusEl.focus();
  }
  if (errEl) errEl.textContent = message;
}

function saveEditorFromForm() {
  if (!ui.modal || ui.modal.type !== 'editor') return;
  const modal = ui.modal;
  const titleEl = document.getElementById('editorTitle');
  const notesEl = document.getElementById('editorNotes');
  const listEl = document.getElementById('editorList');
  const recEl = document.getElementById('editorRecurrence');
  const dateEl = document.getElementById('editorDate');
  const timeEl = document.getElementById('editorTime');
  const endEl = document.getElementById('editorEndTime');
  const remEl = document.getElementById('editorReminder');
  const errorEl = document.getElementById('titleError');
  if (!titleEl || !notesEl || !listEl || !recEl || !dateEl || !timeEl || !endEl || !remEl) return;

  clearEditorTimeError();
  const title = titleEl.value.trim().slice(0, 300);
  if (!title) {
    titleEl.classList.add('invalid');
    if (errorEl) errorEl.textContent = 'Введите название задачи';
    titleEl.focus();
    return;
  }

  let dueDate = isDateStr(dateEl.value) ? dateEl.value : null;
  let dueTime = isTimeStr(timeEl.value) ? timeEl.value : null;
  let dueEndTime = isTimeStr(endEl.value) ? endEl.value : null;
  if (dueEndTime && !dueTime) {
    showEditorTimeError('Сначала укажите время начала', timeEl);
    return;
  }
  if (dueEndTime && dueEndTime <= dueTime) {
    showEditorTimeError('Время окончания должно быть позже времени начала', endEl);
    return;
  }
  if (dueTime && !dueDate) dueDate = todayStr();
  if (!dueDate) {
    dueTime = null;
    dueEndTime = null;
  }
  if (!dueTime) dueEndTime = null;

  let recurrence = RULES.includes(recEl.value) ? recEl.value : 'none';
  if (recurrence !== 'none' && !dueDate) dueDate = todayStr();

  let reminder = remEl.disabled ? 'none' : remEl.value;
  if (!REMINDERS.some(r => r.value === reminder)) reminder = 'none';
  if (!dueDate || !dueTime) reminder = 'none';

  const listId = state.lists.some(list => list.id === listEl.value) ? listEl.value : 'inbox';
  const priority = [0, 1, 2, 3].includes(modal.draft.priority) ? modal.draft.priority : 0;
  const notes = notesEl.value.trim().slice(0, 5000);
  const subtasks = modal.draft.subtasks
    .map(s => ({ id: s.id || uid('s'), title: String(s.title || '').trim().slice(0, 200), done: !!s.done }))
    .filter(s => s.title);

  if (modal.taskId) {
    const task = findTask(modal.taskId);
    if (!task) { closeModal(); return; }
    const scheduleChanged = task.dueDate !== dueDate || task.dueTime !== dueTime || (task.dueEndTime || null) !== dueEndTime || task.reminder !== reminder;
    Object.assign(task, {
      title, notes, listId, dueDate, dueTime, dueEndTime, priority, subtasks,
      recurrence: dueDate ? recurrence : 'none',
      reminder: (dueDate && dueTime) ? reminder : 'none'
    });
    if (scheduleChanged) task.reminderFired = false;
    saveState();
    closeModal();
    renderAll();
    showToast('Изменения сохранены', { type: 'success', duration: 2800 });
  } else {
    const task = {
      id: uid('t'),
      title, notes, listId, dueDate, dueTime, dueEndTime, priority,
      completed: false, completedAt: null,
      createdAt: new Date().toISOString(),
      order: nextOrderForList(listId),
      recurrence: dueDate ? recurrence : 'none',
      reminder: (dueDate && dueTime) ? reminder : 'none',
      reminderFired: false,
      subtasks, pomodoros: 0
    };
    state.tasks.push(task);
    saveState();
    closeModal();
    renderAll();
    showToast(addedToastMessage(task), { type: 'success', duration: 3600 });
  }
}

function deleteTaskFromEditor() {
  if (!ui.modal || ui.modal.type !== 'editor' || !ui.modal.taskId) return;
  const id = ui.modal.taskId;
  closeModal();
  deleteTask(id);
}

/* ==========================================================================
   Списки
   ========================================================================== */
function saveListFromForm() {
  if (!ui.modal || ui.modal.type !== 'list') return;
  const modal = ui.modal;
  const nameEl = document.getElementById('listName');
  const errorEl = document.getElementById('listError');
  if (!nameEl) return;
  const name = nameEl.value.trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!name) {
    nameEl.classList.add('invalid');
    if (errorEl) errorEl.textContent = 'Введите название списка';
    nameEl.focus();
    return;
  }
  const duplicate = state.lists.some(list => list.id !== modal.listId && list.name.toLowerCase() === name.toLowerCase());
  if (duplicate) {
    nameEl.classList.add('invalid');
    if (errorEl) errorEl.textContent = 'Список с таким названием уже есть';
    nameEl.focus();
    return;
  }
  const color = /^#[0-9a-fA-F]{6}$/.test(modal.color || '') ? modal.color : LIST_COLORS[0];
  if (modal.listId) {
    const list = state.lists.find(l => l.id === modal.listId);
    if (!list) { closeModal(); return; }
    list.name = name;
    list.color = color;
    saveState();
    closeModal();
    renderAll();
    showToast('Список обновлён', { type: 'success', duration: 2800 });
  } else {
    state.lists.push({ id: uid('l'), name, color, builtin: false });
    saveState();
    closeModal();
    renderAll();
    showToast(`Список «${name}» создан`, { type: 'success', duration: 3200 });
  }
}

function requestDeleteListFromModal() {
  if (!ui.modal || ui.modal.type !== 'list' || !ui.modal.listId) return;
  const list = state.lists.find(l => l.id === ui.modal.listId);
  if (!list || list.id === 'inbox') return;
  const count = state.tasks.filter(task => task.listId === list.id).length;
  openConfirm({
    title: `Удалить список «${list.name}»?`,
    message: count
      ? `Все его задачи (${pluralTasks(count)}) переместятся во «Входящие». Список можно будет вернуть кнопкой «Отменить» в уведомлении.`
      : 'Список пуст. Его можно будет вернуть кнопкой «Отменить» в уведомлении.',
    confirmLabel: 'Удалить список',
    danger: true,
    iconName: 'trash',
    onConfirm: () => {
      const listIndex = state.lists.findIndex(l => l.id === list.id);
      if (listIndex < 0) return;
      state.lists.splice(listIndex, 1);
      const movedIds = [];
      state.tasks.forEach(task => {
        if (task.listId === list.id) {
          task.listId = 'inbox';
          movedIds.push(task.id);
        }
      });
      if (ui.current.type === 'list' && ui.current.id === list.id) ui.current = { type: 'inbox' };
      if (ui.modal && ui.modal.type === 'editor' && ui.modal.draft.listId === list.id) ui.modal.draft.listId = 'inbox';
      saveState();
      renderAll();
      showToast(`Список «${list.name}» удалён`, {
        actionLabel: 'Отменить', duration: 6500, onAction: () => {
          if (state.lists.some(l => l.id === list.id)) return;
          state.lists.splice(Math.min(listIndex, state.lists.length), 0, list);
          const movedSet = new Set(movedIds);
          state.tasks.forEach(task => { if (movedSet.has(task.id) && task.listId === 'inbox') task.listId = list.id; });
          saveState();
          renderAll();
        }
      });
    }
  });
}

/* ==========================================================================
   Настройки: длительность Помодоро, уведомления, данные
   ========================================================================== */
function applyDurationsFromSettings() {
  const workEl = document.getElementById('setPomoWork');
  const shortEl = document.getElementById('setPomoShort');
  const longEl = document.getElementById('setPomoLong');
  if (!workEl || !shortEl || !longEl) return;
  const prev = { ...state.settings.pomodoro };
  const next = {
    work: clamp(Math.round(Number(workEl.value) || prev.work), 1, 180),
    short: clamp(Math.round(Number(shortEl.value) || prev.short), 1, 60),
    long: clamp(Math.round(Number(longEl.value) || prev.long), 1, 120)
  };
  workEl.value = next.work;
  shortEl.value = next.short;
  longEl.value = next.long;

  const wasIdle = !pomo.running && pomo.remaining === prev[pomo.mode] * 60;
  state.settings.pomodoro = next;
  saveState();

  if (wasIdle) {
    pomo.remaining = next[pomo.mode] * 60;
  } else if (!pomo.running) {
    pomo.remaining = Math.min(pomo.remaining, next[pomo.mode] * 60);
  }
  renderSidebar();
  if (ui.pomodoroOpen) renderPomodoro(false);
}

function requestNotifications() {
  if (!('Notification' in window)) {
    showToast('Браузер не поддерживает уведомления', { type: 'error' });
    return;
  }
  let result;
  try {
    result = Notification.requestPermission();
  } catch (err) {
    refreshNotifyStatus();
    showToast('Не удалось запросить разрешение на уведомления', { type: 'error' });
    return;
  }
  Promise.resolve(result).then(() => {
    refreshNotifyStatus();
    if (Notification.permission === 'granted') {
      showToast('Уведомления включены', { type: 'success' });
      sendNotification('list', 'Напоминания о задачах включены.');
    } else if (Notification.permission === 'denied') {
      showToast('Уведомления запрещены в настройках браузера', { type: 'error' });
    }
  }).catch(() => {
    refreshNotifyStatus();
    showToast('Не удалось включить уведомления в этом режиме', { type: 'error' });
  });
}

function sendNotification(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const notification = new Notification(title, { body, tag: 'tiktak-' + Date.now() });
    notification.onclick = () => {
      try { window.focus(); } catch (err) { /* ignore */ }
      try { notification.close(); } catch (err) { /* ignore */ }
    };
  } catch (err) {
    console.warn('Не удалось показать системное уведомление:', err);
  }
}

function exportData() {
  const backup = {
    app: 'TikTak',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    tasks: state.tasks,
    lists: state.lists,
    settings: state.settings,
    stats: state.stats
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `tiktak-backup-${todayStr()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast('Резервная копия сохранена в загрузки', { type: 'success' });
}

function handleImportFile(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    showToast('Файл слишком большой для импорта', { type: 'error' });
    return;
  }
  const readFile = typeof file.text === 'function'
    ? file.text()
    : new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
        reader.readAsText(file);
      });

  readFile.then(text => {
    let imported;
    try {
      imported = normalizeState(JSON.parse(text));
    } catch (err) {
      showToast(`Не удалось импортировать: ${err.message || 'некорректный файл'}`, { type: 'error', duration: 6000 });
      return;
    }
    openConfirm({
      title: 'Импортировать данные?',
      message: `Файл содержит ${pluralTasks(imported.tasks.length)} и ${imported.lists.length} ${plural(imported.lists.length, ['список', 'списка', 'списков'])}. Текущие задачи, списки и настройки будут заменены.`,
      confirmLabel: 'Импортировать',
      iconName: 'upload',
      onConfirm: () => {
        state = imported;
        saveState();
        resetUiAfterDataChange();
        applyTheme();
        renderAll();
        showToast('Данные импортированы', { type: 'success' });
      }
    });
  }).catch(err => {
    showToast(`Не удалось прочитать файл: ${err.message || 'ошибка'}`, { type: 'error' });
  });
}

function requestResetDemo() {
  const total = state.tasks.length;
  openConfirm({
    title: 'Сбросить все данные?',
    message: `Текущие задачи (${total}), списки, список покупок и настройки будут заменены демонстрационными. Это действие нельзя отменить.`,
    confirmLabel: 'Сбросить',
    danger: true,
    iconName: 'rotate',
    onConfirm: () => {
      state = createSeedState();
      saveState();
      resetUiAfterDataChange();
      applyTheme();
      renderAll();
      showToast('Загружены демонстрационные данные', { type: 'success' });
    }
  });
}

function requestClearData() {
  const total = state.tasks.length;
  const customLists = state.lists.filter(list => list.id !== 'inbox').length;
  const shoppingTotal = Array.isArray(state.shopping) ? state.shopping.length : 0;
  if (total === 0 && customLists === 0 && shoppingTotal === 0) {
    showToast('Задач нет — список уже пуст');
    return;
  }
  const removedParts = [`все задачи (${total})`];
  if (customLists) {
    removedParts.push(`${customLists} ${plural(customLists, ['пользовательский список', 'пользовательских списка', 'пользовательских списков'])}`);
  }
  if (shoppingTotal) {
    removedParts.push(`товары из списка «К покупке» (${shoppingTotal})`);
  }
  const removedText = removedParts.length > 1
    ? `${removedParts.slice(0, -1).join(', ')} и ${removedParts[removedParts.length - 1]}`
    : removedParts[0];
  openConfirm({
    title: 'Очистить все данные?',
    message: `Будут удалены ${removedText}, а также статистика Помодоро. Останется только пустой список «Входящие», настройки вернутся к стандартным. Это действие нельзя отменить.`,
    confirmLabel: 'Очистить',
    danger: true,
    iconName: 'trash',
    onConfirm: () => {
      state = createEmptyState();
      saveState();
      resetUiAfterDataChange();
      applyTheme();
      renderAll();
      showToast('Все задачи и список покупок удалены', { type: 'success' });
    }
  });
}

function resetUiAfterDataChange() {
  ui.current = { type: 'today' };
  ui.searchQuery = '';
  ui.allFilter = 'all';
  ui.calendarMode = 'month';
  syncCalendarToDate(todayStr());
  ui.showCompletedToday = false;
  ui.sidebarOpen = false;
  ui.modal = null;
  ui.pomodoroOpen = false;
  ui.dragTaskId = null;
  ui.dragCalTaskId = null;
  cancelWeekSlotDrag();
  suppressWeekSlotClick = false;
  if (suppressWeekSlotClickTimer) {
    clearTimeout(suppressWeekSlotClickTimer);
    suppressWeekSlotClickTimer = null;
  }
  ui.quickDraft = '';
  ui.shoppingDraft = '';
  ui.focusAfterRender = null;
  els.searchInput.value = '';
  els.sidebar.classList.remove('open');
  els.sidebarOverlay.classList.remove('visible');
  els.modalRoot.innerHTML = '';
  els.drawerRoot.innerHTML = '';
  resetPomodoroRuntime();
}

/* ==========================================================================
   Подтверждения
   ========================================================================== */
function handleConfirmOk() {
  if (!ui.modal || ui.modal.type !== 'confirm') return;
  const callback = ui.modal.onConfirm;
  ui.modal = null;
  renderModal();
  if (typeof callback === 'function') callback();
}

/* ==========================================================================
   Помодоро: запуск и управление
   ========================================================================== */
function openPomodoro() {
  ui.pomodoroOpen = true;
  closeSidebar();
  renderPomodoro(true);
}

function closePomodoro() {
  ui.pomodoroOpen = false;
  renderPomodoro();
  els.drawerRoot.innerHTML = '';
}

function startPomodoro() {
  ensureAudio();
  if (pomo.remaining <= 0) pomo.remaining = modeDurationSec(pomo.mode);
  pomo.running = true;
  pomo.endsAt = Date.now() + pomo.remaining * 1000;
  renderSidebar();
  renderPomodoro(true);
}

function pausePomodoro() {
  if (!pomo.running) return;
  pomo.remaining = Math.max(0, Math.ceil((pomo.endsAt - Date.now()) / 1000));
  pomo.running = false;
  pomo.endsAt = null;
  renderSidebar();
  renderPomodoro(true);
}

function togglePomodoro() {
  if (pomo.running) pausePomodoro();
  else startPomodoro();
}

function resetPomodoro() {
  pomo.running = false;
  pomo.endsAt = null;
  pomo.remaining = modeDurationSec(pomo.mode);
  renderSidebar();
  renderPomodoro(true);
}

function setPomoMode(mode, options = {}) {
  if (!POMO_MODE_LABEL[mode]) return;
  pomo.running = false;
  pomo.endsAt = null;
  pomo.mode = mode;
  pomo.remaining = modeDurationSec(mode);
  if (!options.silent) {
    renderSidebar();
    renderPomodoro(true);
  }
}

function skipPomodoro() {
  if (pomo.mode === 'work') {
    setPomoMode('short');
    showToast('Фокус пропущен — время небольшого перерыва', { duration: 3200 });
  } else {
    setPomoMode('work');
    showToast('Перерыв пропущен — возвращаемся к фокусу', { duration: 3200 });
  }
}

function finishPomodoroPhase() {
  const finished = pomo.mode;
  pomo.running = false;
  pomo.endsAt = null;
  let nextMode;
  let message;

  if (finished === 'work') {
    pomo.cycle += 1;
    const t = todayStr();
    const entry = state.stats.focus[t] || { sessions: 0, minutes: 0 };
    entry.sessions += 1;
    entry.minutes += Math.round(modeDurationSec('work') / 60);
    state.stats.focus[t] = entry;
    if (pomo.taskId) {
      const task = findTask(pomo.taskId);
      if (task && !task.completed) task.pomodoros = (task.pomodoros || 0) + 1;
    }
    nextMode = (pomo.cycle % 4 === 0) ? 'long' : 'short';
    message = nextMode === 'long'
      ? 'Сессия фокуса завершена! Вы сделали 4 сессии — пора на длинный перерыв.'
      : 'Сессия фокуса завершена! Время сделать короткий перерыв.';
  } else {
    nextMode = 'work';
    message = 'Перерыв окончен. Пора вернуться к делам!';
  }

  pomo.mode = nextMode;
  pomo.remaining = modeDurationSec(nextMode);
  saveState();

  const active = document.activeElement;
  const typingInQuickAdd = active && active.closest && active.closest('.quick-add');
  renderSidebar();
  if (!typingInQuickAdd) renderMain();
  if (ui.pomodoroOpen) renderPomodoro(true);
  updateTopbar();

  playChime('pomo');
  sendNotification('Помодоро', message);
  showToast(message, {
    type: 'success',
    actionLabel: nextMode === 'work' ? 'Начать фокус' : 'Начать перерыв',
    onAction: () => startPomodoro(),
    duration: 9000
  });
}

function tickPomodoro() {
  if (!state || !currentUser || !pomo.running || !pomo.endsAt) return;
  const left = Math.ceil((pomo.endsAt - Date.now()) / 1000);
  if (left <= 0) {
    pomo.remaining = 0;
    updatePomoDisplays();
    finishPomodoroPhase();
    return;
  }
  if (left !== pomo.remaining) {
    pomo.remaining = left;
    updatePomoDisplays();
  }
}

/* ==========================================================================
   Звук и напоминания
   ========================================================================== */
function ensureAudio() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return;
  if (!audioCtx) {
    try { audioCtx = new Ctor(); } catch (err) { audioCtx = null; return; }
  }
  if (audioCtx.state === 'suspended') {
    try { audioCtx.resume().catch(() => {}); } catch (err) { /* ignore */ }
  }
}

function playChime(kind = 'pomo') {
  ensureAudio();
  if (!audioCtx) return;
  try {
    const now = audioCtx.currentTime;
    const notes = kind === 'reminder'
      ? [[880, 0], [1174.66, 0.16]]
      : [[659.25, 0], [830.61, 0.14], [987.77, 0.28]];
    notes.forEach(([freq, delay]) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.16, now + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.55);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + 0.62);
    });
  } catch (err) {
    console.warn('Не удалось воспроизвести звук:', err);
  }
}

function checkReminders() {
  if (!state || !currentUser) return;
  const now = Date.now();
  let changed = false;
  state.tasks.forEach(task => {
    if (task.completed || !task.dueDate || !task.dueTime || task.reminder === 'none' || task.reminderFired) return;
    const fireAt = reminderFireAtMs(task);
    const dueAt = dueDateTimeMs(task);
    if (fireAt == null || dueAt == null) return;
    if (now < fireAt) return;
    task.reminderFired = true;
    changed = true;
    // Не показываем уведомления по старым задачам, пропущенным давно
    if (now > dueAt + 60 * 60 * 1000) return;
    const list = getList(task.listId);
    const info = reminderInfo(task.reminder);
    const when = info.value === 'at' ? `срок ${task.dueTime}` : `${info.label.toLowerCase()}, срок ${task.dueTime}`;
    const body = `${task.title} · ${when} · ${list.name}`;
    sendNotification('list · Напоминание', body);
    playChime('reminder');
    showToast(`Напоминание: ${task.title} (${task.dueTime})`, {
      type: 'reminder', duration: 9500, actionLabel: 'Открыть',
      onAction: () => { if (findTask(task.id)) openEditor(task.id); }
    });
  });
  if (changed) saveState();
}

/* ==========================================================================
   Недельная сетка: выбор интервала времени мышью
   ========================================================================== */
function weekColumnHours(col) {
  const startHour = clamp(Number(col && col.dataset.rangeStart) || CAL_WEEK_DEFAULT_START, 0, 23);
  const endHour = clamp(Number(col && col.dataset.rangeEnd) || CAL_WEEK_DEFAULT_END + 1, startHour + 1, 24);
  return { startHour, endHour };
}

function weekMinuteAt(col, clientY, mode = 'round') {
  const { startHour, endHour } = weekColumnHours(col);
  const rect = col.getBoundingClientRect();
  const total = (endHour - startHour) * 60;
  const ratio = rect.height > 0 ? clamp((clientY - rect.top) / rect.height, 0, 1) : 0;
  const raw = startHour * 60 + ratio * total;
  const eps = 0.01;
  const snapped = mode === 'floor'
    ? Math.floor((raw + eps) / 15) * 15
    : mode === 'ceil'
      ? Math.ceil((raw - eps) / 15) * 15
      : Math.round(raw / 15) * 15;
  return clamp(snapped, startHour * 60, endHour * 60);
}

function weekSlotInterval(drag, clientY) {
  const { startHour, endHour } = weekColumnHours(drag.col);
  const maxStart = endHour * 60 - 15;
  const current = clamp(weekMinuteAt(drag.col, clientY, 'floor'), startHour * 60, maxStart);
  const anchor = clamp(drag.anchor, startHour * 60, maxStart);
  const start = Math.min(anchor, current);
  const end = Math.min(Math.max(anchor, current) + 15, endHour * 60);
  return { start, end };
}

function updateWeekSlotGhost() {
  if (!weekSlotDrag || !weekSlotDrag.ghost) return;
  const { startHour } = weekColumnHours(weekSlotDrag.col);
  const startMin = weekSlotDrag.start;
  const endMin = weekSlotDrag.end;
  const top = ((startMin - startHour * 60) / 60) * CAL_WEEK_HOUR_PX;
  const height = Math.max(8, ((endMin - startMin) / 60) * CAL_WEEK_HOUR_PX);
  weekSlotDrag.ghost.style.top = `${top}px`;
  weekSlotDrag.ghost.style.height = `${height}px`;
  const label = weekSlotDrag.ghost.querySelector('.week-slot-ghost-time');
  if (label) label.textContent = `${minutesToTime(startMin)}–${minutesToTime(endMin)}`;
}

function cancelWeekSlotDrag() {
  if (weekSlotDrag && weekSlotDrag.ghost) weekSlotDrag.ghost.remove();
  weekSlotDrag = null;
  document.body.classList.remove('cal-slot-selecting');
}

function handleWeekPointerDown(e) {
  if (e.button !== undefined && e.button !== 0) return;
  if (weekSlotDrag) return;
  const target = e.target;
  if (!target || !target.closest) return;
  const col = target.closest('.week-col[data-date]');
  if (!col) return;
  if (target.closest('[data-cal-chip], button, a, input, select, textarea, [data-action]')) return;
  if (e.pointerType === 'touch') return;
  const { startHour, endHour } = weekColumnHours(col);
  const maxStart = endHour * 60 - 15;
  const anchor = clamp(weekMinuteAt(col, e.clientY, 'floor'), startHour * 60, maxStart);
  weekSlotDrag = {
    col,
    date: col.dataset.date,
    pointerId: e.pointerId,
    anchor,
    start: anchor,
    end: Math.min(anchor + 15, endHour * 60),
    dragging: false,
    startX: e.clientX,
    startY: e.clientY,
    ghost: null
  };
}

function handleWeekPointerMove(e) {
  if (!weekSlotDrag || e.pointerId !== weekSlotDrag.pointerId) return;
  if (!weekSlotDrag.dragging) {
    if (Math.hypot(e.clientX - weekSlotDrag.startX, e.clientY - weekSlotDrag.startY) < 5) return;
    weekSlotDrag.dragging = true;
    document.body.classList.add('cal-slot-selecting');
    const ghost = document.createElement('div');
    ghost.className = 'week-slot-ghost';
    ghost.innerHTML = '<span class="week-slot-ghost-time"></span>';
    weekSlotDrag.ghost = ghost;
    weekSlotDrag.col.appendChild(ghost);
  }
  e.preventDefault();
  const interval = weekSlotInterval(weekSlotDrag, e.clientY);
  weekSlotDrag.start = interval.start;
  weekSlotDrag.end = interval.end;
  updateWeekSlotGhost();
}

function handleWeekPointerUp(e) {
  if (!weekSlotDrag || e.pointerId !== weekSlotDrag.pointerId) return;
  const drag = weekSlotDrag;
  weekSlotDrag = null;
  document.body.classList.remove('cal-slot-selecting');
  if (drag.ghost) drag.ghost.remove();
  if (!drag.dragging) return;
  suppressWeekSlotClick = true;
  if (suppressWeekSlotClickTimer) clearTimeout(suppressWeekSlotClickTimer);
  suppressWeekSlotClickTimer = setTimeout(() => {
    suppressWeekSlotClick = false;
    suppressWeekSlotClickTimer = null;
  }, 120);
  if (!isDateStr(drag.date)) return;
  syncCalendarToDate(drag.date);
  openEditor(null, defaultsForNewTask({
    date: drag.date,
    dueTime: minutesToTime(drag.start),
    dueEndTime: minutesToTime(drag.end)
  }));
}

function handleWeekPointerCancel(e) {
  if (!weekSlotDrag || e.pointerId !== weekSlotDrag.pointerId) return;
  cancelWeekSlotDrag();
}

function openWeekSlotEditor(col, clientY) {
  const date = col.dataset.date;
  if (!isDateStr(date)) return;
  const { startHour, endHour } = weekColumnHours(col);
  const startMin = clamp(weekMinuteAt(col, clientY, 'floor'), startHour * 60, endHour * 60 - 15);
  const endMin = Math.min(startMin + 60, endHour * 60);
  syncCalendarToDate(date);
  openEditor(null, defaultsForNewTask({
    date,
    dueTime: minutesToTime(startMin),
    dueEndTime: minutesToTime(endMin)
  }));
}

/* ==========================================================================
   Перетаскивание: порядок задач и перенос по дням календаря
   ========================================================================== */
function clearDropMarkers() {
  els.main.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
  els.main.querySelectorAll('.cal-cell.cal-drop').forEach(el => el.classList.remove('cal-drop'));
}

function cleanupDrag() {
  ui.dragTaskId = null;
  ui.dragCalTaskId = null;
  els.main.querySelectorAll('.dragging').forEach(el => el.classList.remove('dragging'));
  clearDropMarkers();
}

function handleDragStart(e) {
  const target = e.target;
  if (!target || !target.closest) return;
  const calChip = target.closest('[data-cal-chip]');
  if (calChip) {
    ui.dragCalTaskId = calChip.dataset.id;
    ui.dragTaskId = null;
    calChip.classList.add('dragging');
    try {
      e.dataTransfer.setData('text/plain', calChip.dataset.id);
      e.dataTransfer.effectAllowed = 'move';
    } catch (err) { /* ignore */ }
    return;
  }
  const handle = target.closest('[data-drag-handle]');
  if (handle) {
    const row = handle.closest('.task-row[data-reorderable]');
    if (!row) return;
    ui.dragTaskId = row.dataset.taskId;
    ui.dragCalTaskId = null;
    row.classList.add('dragging');
    try {
      e.dataTransfer.setData('text/plain', row.dataset.taskId);
      e.dataTransfer.effectAllowed = 'move';
    } catch (err) { /* ignore */ }
  }
}

function handleDragOver(e) {
  if (ui.dragCalTaskId) {
    const cell = e.target.closest && e.target.closest('.cal-cell[data-date]');
    if (!cell) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* ignore */ }
    els.main.querySelectorAll('.cal-cell.cal-drop').forEach(el => { if (el !== cell) el.classList.remove('cal-drop'); });
    cell.classList.add('cal-drop');
    return;
  }
  if (ui.dragTaskId) {
    const row = e.target.closest && e.target.closest('.task-row[data-reorderable]');
    if (!row || row.dataset.taskId === ui.dragTaskId) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* ignore */ }
    els.main.querySelectorAll('.drop-before, .drop-after').forEach(el => { if (el !== row) el.classList.remove('drop-before', 'drop-after'); });
    const rect = row.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    row.classList.toggle('drop-after', after);
    row.classList.toggle('drop-before', !after);
  }
}

function handleDrop(e) {
  if (ui.dragCalTaskId) {
    const cell = e.target.closest && e.target.closest('.cal-cell[data-date]');
    if (!cell) return;
    e.preventDefault();
    const taskId = ui.dragCalTaskId;
    const newDate = cell.dataset.date;
    const dropCol = cell.classList.contains('week-col') && cell.dataset.rangeStart ? cell : null;
    const dropMinute = dropCol ? weekMinuteAt(dropCol, e.clientY, 'round') : null;
    cleanupDrag();
    const task = findTask(taskId);
    if (!task || !isDateStr(newDate)) return;

    const prev = {
      dueDate: task.dueDate,
      dueTime: task.dueTime || null,
      dueEndTime: task.dueEndTime || null,
      reminderFired: !!task.reminderFired
    };
    let nextDueTime = prev.dueTime;
    let nextDueEndTime = prev.dueEndTime;

    if (dropCol && dropMinute != null) {
      const { startHour, endHour } = weekColumnHours(dropCol);
      const colStart = startHour * 60;
      const colEnd = endHour * 60;
      const prevStart = timeToMinutes(prev.dueTime);
      const prevEnd = timeToMinutes(prev.dueEndTime);
      const hadTime = prevStart != null;
      const hadRange = hadTime && prevEnd != null && prevEnd > prevStart;
      const duration = hadRange ? prevEnd - prevStart : 60;
      const maxStart = Math.max(colStart, colEnd - duration);
      let newStart = clamp(dropMinute, colStart, maxStart);
      newStart = clamp(Math.round(newStart / 15) * 15, colStart, maxStart);
      nextDueTime = minutesToTime(newStart);
      nextDueEndTime = (!hadTime || hadRange) ? minutesToTime(Math.min(newStart + duration, colEnd)) : '';
      if (nextDueEndTime && nextDueEndTime <= nextDueTime) nextDueEndTime = '';
    }

    const timeChanged = (task.dueTime || null) !== (nextDueTime || null) || (task.dueEndTime || null) !== (nextDueEndTime || null);
    if (task.dueDate === newDate && !timeChanged) return;

    task.dueDate = newDate;
    task.dueTime = nextDueTime || null;
    task.dueEndTime = nextDueEndTime || null;
    task.reminderFired = false;
    saveState();
    renderAll();
    const rangeLabel = task.dueTime ? taskTimeLabel(task) : '';
    const toastText = dropCol && rangeLabel
      ? `Задача перенесена: ${formatDateShort(newDate, true)}, ${rangeLabel}`
      : `Задача перенесена на ${formatDateShort(newDate, true)}`;
    showToast(toastText, {
      actionLabel: 'Отменить', duration: 5200, onAction: () => {
        const current = findTask(taskId);
        if (!current) return;
        current.dueDate = prev.dueDate;
        current.dueTime = prev.dueTime;
        current.dueEndTime = prev.dueEndTime;
        current.reminderFired = prev.reminderFired;
        saveState();
        renderAll();
      }
    });
    return;
  }
  if (ui.dragTaskId) {
    const row = e.target.closest && e.target.closest('.task-row[data-reorderable]');
    if (!row) return;
    e.preventDefault();
    const dragId = ui.dragTaskId;
    const targetId = row.dataset.taskId;
    const after = row.classList.contains('drop-after');
    cleanupDrag();
    if (dragId === targetId) return;
    const ids = [...els.main.querySelectorAll('.task-row[data-reorderable]')].map(el => el.dataset.taskId);
    const without = ids.filter(id => id !== dragId);
    const targetIndex = without.indexOf(targetId);
    if (targetIndex < 0) return;
    without.splice(targetIndex + (after ? 1 : 0), 0, dragId);
    without.forEach((id, index) => {
      const task = findTask(id);
      if (task) task.order = (index + 1) * 10;
    });
    saveState();
    renderSidebar();
    renderMain();
  }
}

/* ==========================================================================
   Делегирование кликов
   ========================================================================== */
function handleActionClick(e) {
  const target = e.target;
  if (!target || !target.closest) return;

  // Клик по пустой ячейке недельной сетки — новая задача на выбранное время
  const slotCol = target.closest('.week-col[data-date]');
  if (slotCol && !target.closest('[data-cal-chip]') && !target.closest('button, a, input, select, textarea')) {
    if (suppressWeekSlotClick) {
      suppressWeekSlotClick = false;
      if (suppressWeekSlotClickTimer) {
        clearTimeout(suppressWeekSlotClickTimer);
        suppressWeekSlotClickTimer = null;
      }
      return;
    }
    openWeekSlotEditor(slotCol, e.clientY);
    return;
  }

  // Кнопки выбора даты и приоритета в редакторе (без data-action)
  const dateBtn = target.closest('[data-editor-date]');
  if (dateBtn) { applyEditorQuickDate(dateBtn.dataset.editorDate); return; }
  const prioBtn = target.closest('[data-editor-priority]');
  if (prioBtn) { setEditorPriority(Number(prioBtn.dataset.editorPriority)); return; }

  const el = target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id;

  switch (action) {
    case 'modal-backdrop':
      if (e.target === el) closeModal();
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'confirm-ok':
      handleConfirmOk();
      break;
    case 'close-sidebar':
      closeSidebar();
      break;
    case 'nav':
      goTo({ type: el.dataset.view });
      break;
    case 'nav-list':
      goTo({ type: 'list', id: el.dataset.id });
      break;
    case 'shopping-toggle':
      toggleShoppingItem(id);
      break;
    case 'shopping-remove':
      removeShoppingItem(id);
      break;
    case 'shopping-clear-bought':
      clearBoughtShopping();
      break;
    case 'go-today':
      goTo({ type: 'today' });
      break;
    case 'edit-list':
      openListModal(el.dataset.id);
      break;
    case 'add-list':
      openListModal(null);
      break;
    case 'open-settings':
      openSettings();
      break;
    case 'open-pomodoro':
      openPomodoro();
      break;
    case 'close-pomodoro':
      closePomodoro();
      break;
    case 'toggle-theme':
      toggleTheme();
      break;
    case 'clear-search':
      clearSearch(true);
      break;
    case 'new-task':
      openEditor(null, defaultsForNewTask({ date: el.dataset.date || undefined, listId: el.dataset.listId || undefined }));
      break;
    case 'toggle-task':
      completeTask(id);
      break;
    case 'restore-task':
      restoreTask(id);
      break;
    case 'edit-task':
      openEditor(id);
      break;
    case 'delete-task':
      deleteTask(id);
      break;
    case 'delete-task-editor':
      deleteTaskFromEditor();
      break;
    case 'delete-list':
      requestDeleteListFromModal();
      break;
    case 'toggle-done-today':
      ui.showCompletedToday = !ui.showCompletedToday;
      renderMain();
      break;
    case 'all-filter':
      ui.allFilter = el.dataset.filter;
      renderMain();
      break;
    case 'clear-completed':
      requestClearCompleted();
      break;
    case 'cal-prev': {
      if (ui.calendarMode === 'week') {
        syncCalendarToDate(addDays(ui.selectedDate, -7));
      } else {
        let m = ui.calendarMonth - 1;
        let y = ui.calendarYear;
        if (m < 0) { m = 11; y -= 1; }
        syncCalendarToDate(toDateStr(new Date(y, m, 1, 12)));
      }
      renderAll();
      break;
    }
    case 'cal-next': {
      if (ui.calendarMode === 'week') {
        syncCalendarToDate(addDays(ui.selectedDate, 7));
      } else {
        let m = ui.calendarMonth + 1;
        let y = ui.calendarYear;
        if (m > 11) { m = 0; y += 1; }
        syncCalendarToDate(toDateStr(new Date(y, m, 1, 12)));
      }
      renderAll();
      break;
    }
    case 'cal-today':
      syncCalendarToDate(todayStr());
      renderAll();
      break;
    case 'cal-mode':
      if (el.dataset.mode === 'week' || el.dataset.mode === 'month') {
        ui.calendarMode = el.dataset.mode;
        if (ui.calendarMode === 'week') syncCalendarToDate(ui.selectedDate);
        renderAll();
      }
      break;
    case 'cal-select':
      if (el.dataset.date && isDateStr(el.dataset.date)) {
        const wasWeek = ui.calendarMode === 'week';
        ui.selectedDate = el.dataset.date;
        if (!wasWeek) {
          // В месячном виде остаёмся в отображаемом месяце, даже если кликнули соседний день
          const d = parseDate(el.dataset.date);
          if (d.getMonth() === ui.calendarMonth && d.getFullYear() === ui.calendarYear) syncCalendarToDate(el.dataset.date);
        } else {
          syncCalendarToDate(el.dataset.date);
        }
        renderAll();
      }
      break;
    case 'pomo-toggle':
      togglePomodoro();
      break;
    case 'pomo-reset':
      resetPomodoro();
      break;
    case 'pomo-skip':
      skipPomodoro();
      break;
    case 'pomo-mode':
      setPomoMode(el.dataset.mode);
      break;
    case 'subtask-add':
      addSubtaskFromInput();
      break;
    case 'subtask-toggle':
      toggleSubtask(id);
      break;
    case 'subtask-remove':
      removeSubtask(id);
      break;
    case 'list-color':
      if (ui.modal && ui.modal.type === 'list' && /^#[0-9a-fA-F]{6}$/.test(el.dataset.color || '')) {
        ui.modal.color = el.dataset.color;
        els.modalRoot.querySelectorAll('.color-swatch').forEach(btn => {
          const active = btn.dataset.color === el.dataset.color;
          btn.classList.toggle('active', active);
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      }
      break;
    case 'set-theme':
      setTheme(el.dataset.theme);
      break;
    case 'request-notifications':
      requestNotifications();
      break;
    case 'export-data':
      exportData();
      break;
    case 'import-data':
      els.importFile.value = '';
      els.importFile.click();
      break;
    case 'reset-demo':
      requestResetDemo();
      break;
    case 'clear-data':
      requestClearData();
      break;
    case 'auth-tab':
      switchAuthMode(el.dataset.mode);
      break;
    case 'toggle-secret':
      toggleSecret(el);
      break;
    case 'logout':
      requestLogout();
      break;
    case 'change-password':
      openPasswordModal();
      break;
    default:
      break;
  }
}

/* ==========================================================================
   Поля ввода, формы, горячие клавиши
   ========================================================================== */
function handleInput(e) {
  const t = e.target;
  if (!t || !t.id) return;
  if (t.id.indexOf('auth') === 0) {
    handleAuthInput(t);
    return;
  }
  if (t.id === 'pwdCurrent' || t.id === 'pwdNew' || t.id === 'pwdNew2') {
    clearPasswordErrorOnInput(t);
    return;
  }
  if (t.id === 'quickAddInput') {
    ui.quickDraft = t.value;
    refreshQuickPreview();
  } else if (t.id === 'shoppingInput') {
    ui.shoppingDraft = t.value;
    const submit = document.getElementById('shoppingSubmit');
    if (submit) submit.disabled = !t.value.trim();
  } else if (t.id === 'searchInput') {
    handleSearchInput(t.value);
  } else if (t.id === 'editorTitle') {
    t.classList.remove('invalid');
    const err = document.getElementById('titleError');
    if (err) err.textContent = '';
  } else if (t.id === 'editorTime' || t.id === 'editorEndTime') {
    clearEditorTimeError();
  } else if (t.id === 'listName') {
    t.classList.remove('invalid');
    const err = document.getElementById('listError');
    if (err) err.textContent = '';
  }
}

function handleChange(e) {
  const t = e.target;
  if (!t) return;
  if (t.id === 'pomoTaskSelect') {
    pomo.taskId = t.value || null;
    return;
  }
  if (t.id === 'editorDate' || t.id === 'editorTime' || t.id === 'editorEndTime') {
    if (t.id !== 'editorDate') clearEditorTimeError();
    syncEditorReminder();
    return;
  }
  if (t.id === 'editorRecurrence') {
    if (t.value !== 'none') {
      const dateEl = document.getElementById('editorDate');
      if (dateEl && !dateEl.value) dateEl.value = todayStr();
    }
    syncEditorReminder();
    return;
  }
  if (t.id === 'setPomoWork' || t.id === 'setPomoShort' || t.id === 'setPomoLong') {
    applyDurationsFromSettings();
    return;
  }
  if (t.id === 'importFile') {
    handleImportFile(t);
  }
  if (t.id === 'authRegLegacy') {
    handleAuthInput(t);
  }
}

function handleSubmit(e) {
  const form = e.target;
  if (!form || !form.id) return;
  if (form.id === 'quickAddForm') {
    e.preventDefault();
    handleQuickAddSubmit();
  } else if (form.id === 'shoppingForm') {
    e.preventDefault();
    handleShoppingAddSubmit();
  } else if (form.id === 'editorForm') {
    e.preventDefault();
    saveEditorFromForm();
  } else if (form.id === 'listForm') {
    e.preventDefault();
    saveListFromForm();
  } else if (form.id === 'settingsForm') {
    e.preventDefault();
    closeModal();
  } else if (form.id === 'passwordForm') {
    e.preventDefault();
    savePasswordFromForm();
  } else if (form.id === 'authLoginForm') {
    e.preventDefault();
    handleLoginSubmit();
  } else if (form.id === 'authRegisterForm') {
    e.preventDefault();
    handleRegisterSubmit();
  }
}

function getActiveOverlay() {
  if (ui.modal) return els.modalRoot.querySelector('[role="dialog"], [role="alertdialog"]');
  if (ui.pomodoroOpen) return els.drawerRoot.querySelector('.pomo-drawer');
  return null;
}

function trapFocus(e) {
  if (e.key !== 'Tab') return;
  const overlay = getActiveOverlay();
  if (!overlay) return;
  const focusables = [...overlay.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null);
  if (!focusables.length) {
    e.preventDefault();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement;
  if (e.shiftKey) {
    if (active === first || !overlay.contains(active)) {
      e.preventDefault();
      last.focus();
    }
  } else if (active === last || !overlay.contains(active)) {
    e.preventDefault();
    first.focus();
  }
}

function handleKeydown(e) {
  if (e.key === 'Tab') {
    trapFocus(e);
    return;
  }
  // На экране входа горячие клавиши приложения не работают
  if (!currentUser) return;

  const target = e.target;
  const tag = target && target.tagName ? target.tagName : '';

  // Enter в поле подзадачи добавляет её, не отправляя форму
  if (target && target.id === 'subtaskInput' && e.key === 'Enter') {
    e.preventDefault();
    addSubtaskFromInput();
    return;
  }

  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable);
  const mod = e.ctrlKey || e.metaKey;

  // Ctrl/Cmd + K — поиск
  if (mod && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (ui.modal || ui.pomodoroOpen) return;
    els.searchInput.focus();
    els.searchInput.select();
    return;
  }

  // Ctrl/Cmd + Enter — сохранить задачу
  if (mod && e.key === 'Enter') {
    if (ui.modal && ui.modal.type === 'editor') {
      e.preventDefault();
      saveEditorFromForm();
    }
    return;
  }

  if (e.key === 'Escape') {
    if (ui.modal) { closeModal(); return; }
    if (ui.pomodoroOpen) { closePomodoro(); return; }
    if (ui.sidebarOpen) { closeSidebar(); return; }
    if (target === els.searchInput && els.searchInput.value) {
      e.preventDefault();
      clearSearch(true);
    }
    return;
  }

  if (mod || e.altKey) return;
  if (isTyping) return;
  if (ui.modal || ui.pomodoroOpen) return;

  const key = e.key.toLowerCase();
  if (key === 'n' || key === 'т') {
    e.preventDefault();
    openEditor(null, defaultsForNewTask());
  } else if (key === '/') {
    e.preventDefault();
    els.searchInput.focus();
    els.searchInput.select();
  } else if (key === 'p' || key === 'з') {
    e.preventDefault();
    openPomodoro();
  } else if (key === 't' || key === 'е') {
    e.preventDefault();
    goTo({ type: 'today' });
  }
}

/* ==========================================================================
   Привязка событий и запуск
   ========================================================================== */
function bindEvents() {
  document.addEventListener('click', handleActionClick);
  document.addEventListener('input', handleInput);
  document.addEventListener('change', handleChange);
  document.addEventListener('submit', handleSubmit);
  document.addEventListener('keydown', handleKeydown);
  document.addEventListener('pointerdown', handleWeekPointerDown);
  document.addEventListener('pointermove', handleWeekPointerMove);
  document.addEventListener('pointerup', handleWeekPointerUp);
  document.addEventListener('pointercancel', handleWeekPointerCancel);
  els.menuBtn.addEventListener('click', openSidebar);

  els.main.addEventListener('dragstart', handleDragStart);
  els.main.addEventListener('dragover', handleDragOver);
  els.main.addEventListener('drop', handleDrop);
  els.main.addEventListener('dragend', cleanupDrag);
  els.main.addEventListener('dragleave', e => {
    if (!e.relatedTarget || !els.main.contains(e.relatedTarget)) clearDropMarkers();
  });

  // Клавиатурная активация календарных ячеек и карточек
  els.main.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target;
    if (!target || !target.matches) return;
    if (target.matches('.cal-cell[data-action="cal-select"], .cal-chip[data-action], .week-col[data-date]')) {
      e.preventDefault();
      target.click();
    }
  });

  // Звук можно включить только после действия пользователя
  document.addEventListener('pointerdown', ensureAudio, { capture: true, passive: true });
  document.addEventListener('keydown', ensureAudio, { capture: true, passive: true });

  if (darkMedia) {
    const onChange = () => {
      if (state && state.settings.theme === 'system') {
        applyTheme();
        updateTopbar();
      } else if (!state && authThemePref() === 'system') {
        applyTheme();
        updateAuthThemeButton();
      }
    };
    if (darkMedia.addEventListener) darkMedia.addEventListener('change', onChange);
    else if (darkMedia.addListener) darkMedia.addListener(onChange);
  }

  // Вход и выход в соседней вкладке синхронизируются через localStorage
  window.addEventListener('storage', handleAuthStorageSync);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      tickPomodoro();
      checkReminders();
    }
  });
}

function init() {
  syncCalendarToDate(todayStr());
  resetPomodoroRuntime();
  bindEvents();

  const sessionUser = getSessionUser();
  if (sessionUser) {
    enterApp(sessionUser);
  } else {
    const store = loadAccounts();
    authUi.mode = store.users.length ? 'login' : 'register';
    authUi.notice = '';
    authUi.draft.login = { login: getLastLogin(), password: '' };
    authUi.draft.register = { name: '', login: '', password: '', password2: '', importLegacy: false };
    showAuthScreen();
  }

  pomoTickHandle = setInterval(tickPomodoro, 250);
  reminderHandle = setInterval(checkReminders, 20000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
