/* ==========================================================================
   Тик-Так — отрисовка интерфейса: сайдбар, топбар, все представления
   ========================================================================== */
'use strict';

const els = {
  app: document.getElementById('app'),
  authRoot: document.getElementById('authRoot'),
  sidebar: document.getElementById('sidebar'),
  sidebarOverlay: document.getElementById('sidebarOverlay'),
  main: document.getElementById('main'),
  viewTitle: document.getElementById('viewTitle'),
  viewSubtitle: document.getElementById('viewSubtitle'),
  searchBox: document.getElementById('searchBox'),
  searchInput: document.getElementById('searchInput'),
  searchClear: document.getElementById('searchClear'),
  themeToggle: document.getElementById('themeToggle'),
  modalRoot: document.getElementById('modalRoot'),
  drawerRoot: document.getElementById('drawerRoot'),
  toastRoot: document.getElementById('toastRoot'),
  importFile: document.getElementById('importFile'),
  menuBtn: document.getElementById('menuBtn')
};

/* ==========================================================================
   Вспомогательные штуки для представлений
   ========================================================================== */
function isSearchActive() {
  return ui.searchQuery.trim().length > 0;
}

function normalizeQuery(value) {
  return String(value || '').trim().toLowerCase().replace(/ё/g, 'е');
}

function getSearchResults() {
  const q = normalizeQuery(ui.searchQuery);
  if (!q) return [];
  const found = [];
  state.tasks.forEach(task => {
    const list = getList(task.listId);
    const haystack = [task.title, task.notes, list.name, ...task.subtasks.map(s => s.title)]
      .join('\n').toLowerCase().replace(/ё/g, 'е');
    if (!haystack.includes(q)) return;
    const title = task.title.toLowerCase().replace(/ё/g, 'е');
    let score = 1;
    if (title === q) score = 5;
    else if (title.startsWith(q)) score = 4;
    else if (title.includes(q)) score = 3;
    else if (list.name.toLowerCase().replace(/ё/g, 'е').includes(q)) score = 2;
    found.push({ task, score });
  });
  found.sort((a, b) => {
    if (a.task.completed !== b.task.completed) return a.task.completed ? 1 : -1;
    if (b.score !== a.score) return b.score - a.score;
    const ad = a.task.dueDate || '9999-12-31';
    const bd = b.task.dueDate || '9999-12-31';
    if (ad !== bd) return ad < bd ? -1 : 1;
    return sortByOrder(a.task, b.task);
  });
  return found.map(item => item.task);
}

function currentListForView() {
  if (ui.current.type === 'list') return getList(ui.current.id);
  if (ui.current.type === 'inbox') return getList('inbox');
  return null;
}

function getViewInfo() {
  const t = todayStr();
  const counts = computeCounts();
  const now = new Date();

  if (isSearchActive()) {
    const results = getSearchResults();
    const q = ui.searchQuery.trim();
    return {
      title: 'Поиск',
      subtitle: results.length
        ? `Найдено: ${results.length} по запросу «${q}»`
        : `По запросу «${q}» ничего не найдено`
    };
  }

  switch (ui.current.type) {
    case 'today':
      return {
        title: 'Сегодня',
        subtitle: `${formatDayLong(t)} · ${counts.today ? pluralTasks(counts.today) + ' к выполнению' : 'активных задач нет'}`
      };
    case 'inbox':
      return {
        title: 'Входящие',
        subtitle: `Всё, что ещё не разобрано по спискам · ${pluralTasks(counts.inbox)}`
      };
    case 'upcoming':
      return {
        title: 'Ближайшие 7 дней',
        subtitle: `${formatDateRange(addDays(t, 1), addDays(t, 7))} · ${counts.upcoming ? pluralTasks(counts.upcoming) : 'свободно'}`
      };
    case 'calendar': {
      let sub;
      if (ui.calendarMode === 'week') {
        const dow = (parseDate(ui.selectedDate).getDay() + 6) % 7;
        const start = addDays(ui.selectedDate, -dow);
        sub = `Неделя ${formatDateRange(start, addDays(start, 6))}`;
      } else {
        sub = `${MONTHS_NOM[ui.calendarMonth]} ${ui.calendarYear} · распределите дела по дням`;
      }
      return { title: 'Календарь', subtitle: sub };
    }
    case 'shopping': {
      const items = Array.isArray(state.shopping) ? state.shopping : [];
      const left = items.filter(item => !item.done).length;
      const bought = items.length - left;
      let sub = 'Список покупок под рукой';
      if (items.length && left) {
        sub = `Купить: ${left} ${plural(left, ['товар', 'товара', 'товаров'])}${bought ? ` · куплено: ${bought}` : ''}`;
      } else if (items.length) {
        sub = `Всё куплено: ${items.length} ${plural(items.length, ['товар', 'товара', 'товаров'])}`;
      }
      return { title: 'К покупке', subtitle: sub };
    }
    case 'all':
      return {
        title: 'Все задачи',
        subtitle: `${pluralTasks(counts.all)} · ${counts.completed} выполнено`
      };
    case 'completed':
      return {
        title: 'Выполнено',
        subtitle: `${pluralTasks(counts.completed)} · ${counts.doneToday} сегодня`
      };
    case 'list': {
      const list = currentListForView();
      if (!list) return { title: 'Входящие', subtitle: '' };
      const items = state.tasks.filter(task => task.listId === list.id);
      const active = items.filter(task => !task.completed).length;
      const done = items.length - active;
      return {
        title: list.name,
        subtitle: `${pluralTasks(active)} в работе · ${done} выполнено`
      };
    }
    default:
      return { title: 'Сегодня', subtitle: '' };
  }
}

/* ==========================================================================
   Сайдбар и топбар
   ========================================================================== */
function renderSidebar() {
  const counts = computeCounts();
  const cur = ui.current;
  const today = todayStr();
  const active = !isSearchActive();

  const navBtn = (view, label, iconName, count) => {
    const isActive = active && cur.type === view;
    const countHtml = count == null ? '' : `<span class="nav-count ${count === 0 ? 'zero' : ''}">${count}</span>`;
    return `<button class="nav-item ${isActive ? 'active' : ''}" type="button" data-action="nav" data-view="${view}">
      ${icon(iconName)}
      <span class="nav-label">${esc(label)}</span>
      ${countHtml}
    </button>`;
  };

  const customLists = state.lists.filter(list => list.id !== 'inbox');
  const listHtml = customLists.map(list => {
    const count = counts.lists[list.id] || 0;
    const isActive = active && cur.type === 'list' && cur.id === list.id;
    return `<div class="list-item ${isActive ? 'active' : ''}">
      <button class="nav-item ${isActive ? 'active' : ''}" type="button" data-action="nav-list" data-id="${esc(list.id)}">
        <span class="list-dot" style="--list-color:${esc(list.color)}"></span>
        <span class="nav-label">${esc(list.name)}</span>
        <span class="nav-count ${count === 0 ? 'zero' : ''}">${count}</span>
      </button>
      <button class="list-edit-btn" type="button" data-action="edit-list" data-id="${esc(list.id)}" aria-label="Изменить список ${esc(list.name)}" title="Изменить список">
        ${icon('edit')}
      </button>
    </div>`;
  }).join('');

  // Виджет Помодоро
  const running = pomo.running;
  const paused = !running && pomo.remaining < modeDurationSec(pomo.mode);
  let pomoSub;
  let widgetClass = '';
  let widgetIcon = 'timer';
  if (running) {
    widgetClass = 'running';
    pomoSub = `${POMO_MODE_LABEL[pomo.mode]} · ${formatPomoTime(pomo.remaining)}`;
    widgetIcon = 'timer';
  } else if (paused) {
    widgetClass = 'paused';
    pomoSub = `Пауза · ${formatPomoTime(pomo.remaining)}`;
    widgetIcon = 'pause';
  } else {
    pomoSub = `Фокус · ${state.settings.pomodoro.work} мин`;
    widgetIcon = 'play';
  }

  const user = currentUser;
  const userCardHtml = user ? `
      <div class="sidebar-user">
        <span class="avatar" aria-hidden="true">${esc(userInitials(user.name))}</span>
        <span class="sidebar-user-text">
          <strong>${esc(user.name)}</strong>
          <span>@${esc(user.login)}</span>
        </span>
        <button class="icon-btn sm sidebar-user-logout" type="button" data-action="logout" aria-label="Выйти из аккаунта" title="Выйти из аккаунта">${icon('logout')}</button>
      </div>` : '';

  els.sidebar.innerHTML = `
    <div class="brand">
      <div class="brand-mark">${icon('check')}</div>
      <div class="brand-text">
        <span class="brand-name">list</span>
        <span class="brand-sub">планировщик дел</span>
      </div>
    </div>
    <div class="sidebar-scroll">
      <nav class="nav-group" aria-label="Обзор">
        <div class="nav-group-label"><span>Обзор</span></div>
        ${navBtn('today', 'Сегодня', 'sun', counts.today)}
        ${navBtn('upcoming', 'Ближайшие 7 дней', 'calendar-days', counts.upcoming)}
        ${navBtn('calendar', 'Календарь', 'calendar', null)}
        ${navBtn('all', 'Все задачи', 'list-checks', counts.all)}
        ${navBtn('completed', 'Выполнено', 'check-circle', counts.completed)}
      </nav>
      <div class="nav-group">
        <div class="nav-group-label"><span>Списки</span></div>
        ${navBtn('shopping', 'К покупке', 'cart', counts.shopping)}
        ${navBtn('inbox', 'Входящие', 'inbox', counts.inbox)}
        <div class="list-group">${listHtml}</div>
        <button class="nav-add-list" type="button" data-action="add-list">
          ${icon('list-plus')}
          <span>Новый список</span>
        </button>
      </div>
    </div>
    <div class="sidebar-footer">
      <button class="pomo-widget ${widgetClass}" type="button" data-action="open-pomodoro" aria-label="Открыть таймер Помодоро">
        <span class="pomo-widget-icon">${icon(widgetIcon)}</span>
        <span class="pomo-widget-text">
          <strong>Помодоро</strong>
          <span data-pomo-side>${esc(pomoSub)}</span>
        </span>
        <span class="pomo-widget-dot"></span>
      </button>
      <button class="nav-item sidebar-settings" type="button" data-action="open-settings">
        ${icon('settings')}
        <span class="nav-label">Настройки</span>
      </button>
      ${userCardHtml}
    </div>
  `;

  els.sidebar.classList.toggle('open', ui.sidebarOpen);
  els.sidebarOverlay.classList.toggle('visible', ui.sidebarOpen);
}

function updateTopbar(keepSearch = false) {
  const info = getViewInfo();
  els.viewTitle.textContent = info.title;
  els.viewSubtitle.textContent = info.subtitle;

  if (!keepSearch) {
    if (els.searchInput.value !== ui.searchQuery) els.searchInput.value = ui.searchQuery;
  }
  const hasQuery = els.searchInput.value.trim().length > 0;
  els.searchBox.classList.toggle('has-value', hasQuery);
  els.searchClear.hidden = !hasQuery;

  const resolved = resolvedTheme();
  els.themeToggle.innerHTML = icon(resolved === 'dark' ? 'sun' : 'moon');
  els.themeToggle.setAttribute('aria-label', resolved === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
  els.themeToggle.title = resolved === 'dark' ? 'Светлая тема' : 'Тёмная тема';

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0c101b' : '#f3f5fa');
}

/* ==========================================================================
   Строка задачи
   ========================================================================== */
const REMINDER_SHORT = { at: 'В срок', '10m': 'За 10 мин', '30m': 'За 30 мин', '1h': 'За 1 час', '1d': 'За 1 день' };

function taskRowHtml(task, opts = {}) {
  const {
    showList = true,
    showDate = true,
    draggable = false,
    highlight = '',
    showNotes = true,
    showRecurrence = true,
    showPomodoro = false
  } = opts;

  const list = getList(task.listId);
  const meta = [];

  if (!task.completed && showDate && task.dueDate) {
    const info = getDueInfo(task.dueDate);
    meta.push(`<span class="meta-item meta-due ${info.cls}" ${info.title ? `title="${esc(info.title)}"` : ''}>${icon('calendar')}${esc(info.text)}</span>`);
  }
  if (task.dueTime) {
    const timeLabel = taskTimeLabel(task);
    meta.push(`<span class="meta-item" title="${task.dueEndTime ? 'Интервал' : 'Время'}">${icon('clock')}${esc(timeLabel)}</span>`);
  }
  if (showList) {
    meta.push(`<span class="meta-item meta-list" style="--list-color:${esc(list.color)}"><span class="meta-list-dot"></span>${esc(list.name)}</span>`);
  }
  if (showRecurrence && task.recurrence && task.recurrence !== 'none') {
    meta.push(`<span class="meta-item meta-recurring" title="Повтор: ${esc(RULE_SHORT[task.recurrence] || '')}">${icon('repeat')}${esc(RULE_LABEL[task.recurrence])}</span>`);
  }
  if (task.subtasks.length) {
    const doneCount = task.subtasks.filter(s => s.done).length;
    meta.push(`<span class="meta-item" title="Подзадачи">${icon('list-checks')}${doneCount}/${task.subtasks.length}</span>`);
  }
  if (task.reminder && task.reminder !== 'none' && !task.completed) {
    meta.push(`<span class="meta-item" title="Напоминание: ${esc(reminderInfo(task.reminder).label)}">${icon('bell')}${esc(REMINDER_SHORT[task.reminder] || '')}</span>`);
  }
  if (showPomodoro && task.pomodoros > 0) {
    meta.push(`<span class="meta-item" title="Сессий фокуса">${icon('timer')}${task.pomodoros}</span>`);
  }
  if (task.completed) {
    const completed = formatCompletedAt(task.completedAt);
    if (completed) meta.push(`<span class="meta-item completed-date">${icon('check-circle')}${esc(completed)}</span>`);
  }

  const titleHtml = highlight ? highlightText(task.title, highlight) : esc(task.title);
  const notesHtml = task.notes && showNotes
    ? `<p class="task-notes">${highlight ? highlightText(task.notes, highlight) : esc(task.notes)}</p>`
    : '';

  const checkAction = task.completed ? 'restore-task' : 'toggle-task';
  const checkLabel = task.completed ? 'Вернуть задачу в активные' : `Выполнить задачу: ${task.title}`;
  const checkTitle = task.completed ? 'Вернуть в активные' : 'Отметить выполненной';

  const dragHtml = draggable && !task.completed
    ? `<span class="task-drag" draggable="true" data-drag-handle="true" title="Перетащите, чтобы изменить порядок" aria-hidden="true">${icon('grip')}</span>`
    : '';

  const prioHtml = task.priority > 0
    ? `<span class="task-prio" title="${esc(PRIORITY_LABEL[task.priority])}" aria-label="${esc(PRIORITY_LABEL[task.priority])}">${icon('flag')}</span>`
    : '';

  const actionsHtml = task.completed
    ? `<div class="task-actions always">
        <button class="row-btn" type="button" data-action="restore-task" data-id="${esc(task.id)}" title="Вернуть в активные" aria-label="Вернуть задачу в активные">${icon('rotate')}</button>
        <button class="row-btn danger" type="button" data-action="delete-task" data-id="${esc(task.id)}" title="Удалить задачу" aria-label="Удалить задачу">${icon('trash')}</button>
      </div>`
    : `<div class="task-actions">
        <button class="row-btn" type="button" data-action="edit-task" data-id="${esc(task.id)}" title="Редактировать" aria-label="Редактировать задачу">${icon('edit')}</button>
        <button class="row-btn danger" type="button" data-action="delete-task" data-id="${esc(task.id)}" title="Удалить задачу" aria-label="Удалить задачу">${icon('trash')}</button>
      </div>`;

  return `<div class="task-row ${task.completed ? 'completed' : ''} ${draggable && !task.completed ? 'reorderable' : ''}" data-task-id="${esc(task.id)}" data-prio="${task.priority}" data-list-id="${esc(task.listId)}" ${draggable && !task.completed ? 'data-reorderable="1"' : ''}>
    ${dragHtml}
    <button class="task-check ${task.completed ? 'done' : ''}" type="button" data-action="${checkAction}" data-id="${esc(task.id)}" aria-label="${esc(checkLabel)}" aria-pressed="${task.completed ? 'true' : 'false'}" title="${checkTitle}">${icon('check')}</button>
    <div class="task-body">
      <button class="task-title" type="button" data-action="edit-task" data-id="${esc(task.id)}">${titleHtml}</button>
      ${notesHtml}
      ${meta.length ? `<div class="task-meta">${meta.join('')}</div>` : ''}
    </div>
    <div class="task-side">
      ${prioHtml}
      ${actionsHtml}
    </div>
  </div>`;
}

/* ==========================================================================
   Быстрое добавление
   ========================================================================== */
function quickAddContext() {
  if (ui.current.type === 'today') return { listId: 'inbox', dueDate: todayStr() };
  if (ui.current.type === 'list') return { listId: currentListForView().id, dueDate: null };
  return { listId: 'inbox', dueDate: null };
}

function quickPreviewHtml(text, defaults) {
  if (!text.trim()) {
    return `<span class="quick-hint">${icon('sparkles')}<span>Подсказка: <em>«Завтра с 10:00 до 12:00 созвон #Работа !высокий»</em></span></span>`;
  }
  const parsed = parseQuickAdd(text, defaults);
  if (!parsed.tokens.length) {
    return `<span class="quick-hint">${icon('sparkles')}<span>Можно указать дату, время или интервал, список и приоритет: <em>«сегодня с 10:00 до 12:00», «#Работа», «!высокий»</em></span></span>`;
  }
  const chips = parsed.tokens.map(tok => {
    if (tok.type === 'date') return `<span class="qp-chip date">${icon('calendar')}${esc(tok.label)}</span>`;
    if (tok.type === 'time') return `<span class="qp-chip time">${icon('clock')}${esc(tok.label)}</span>`;
    if (tok.type === 'list') return `<span class="qp-chip list" style="--list-color:${esc(tok.color)}">${esc(tok.label)}</span>`;
    if (tok.type === 'priority') return `<span class="qp-chip ${tok.cls}">${icon('flag')}${esc(tok.label)}</span>`;
    return '';
  }).join('');
  const noTitle = parsed.title ? '' : '<span class="quick-hint">без названия — будет «Новая задача»</span>';
  return `<span class="quick-preview-label">Распознано:</span>${chips}${noTitle}`;
}

function quickAddHtml() {
  const ctx = quickAddContext();
  let placeholder = 'Что нужно сделать? Например: «Завтра в 10:00 позвонить #Личное»';
  if (ui.current.type === 'today') placeholder = 'Что нужно сделать сегодня? Например: «В 18:00 зал #Здоровье»';
  if (ui.current.type === 'list') placeholder = `Добавить задачу в список «${currentListForView().name}»`;
  if (ui.current.type === 'inbox') placeholder = 'Что нужно сделать? Например: «Завтра в 10:00 позвонить #Личное»';
  const hasText = ui.quickDraft.trim().length > 0;
  return `<form class="quick-add" id="quickAddForm" autocomplete="off">
    <div class="quick-add-row">
      <span class="quick-add-icon" aria-hidden="true">${icon('plus')}</span>
      <input class="quick-add-input" id="quickAddInput" type="text" maxlength="300" placeholder="${esc(placeholder)}" value="${esc(ui.quickDraft)}" aria-label="Быстрое добавление задачи" autocomplete="off">
      <button class="quick-add-submit" id="quickAddSubmit" type="submit" ${hasText ? '' : 'disabled'} aria-label="Добавить задачу">
        <span>Добавить</span>${icon('arrow-right')}
      </button>
    </div>
    <div class="quick-add-foot" id="quickPreview">${quickPreviewHtml(ui.quickDraft, ctx)}</div>
  </form>`;
}

/* ==========================================================================
   Пустые состояния
   ========================================================================== */
function emptyStateHtml({ iconName = 'sparkles', title, text, actionLabel, actionAttrs = '', celebrate = false, compact = false }) {
  return `<div class="empty ${compact ? 'compact' : ''}">
    <div class="empty-art ${celebrate ? 'empty-celebrate' : ''}">${icon(iconName)}</div>
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    ${actionLabel ? `<button class="btn btn-primary btn-sm" type="button" ${actionAttrs}>${icon('plus')}${esc(actionLabel)}</button>` : ''}
  </div>`;
}

/* ==========================================================================
   Сегодня
   ========================================================================== */
function renderTodayView() {
  const t = todayStr();
  const stats = getTodayStats();
  const active = state.tasks.filter(task => !task.completed);
  const overdue = active.filter(task => task.dueDate && task.dueDate < t)
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : sortByTimeThenOrder(a, b)));
  const todayTasks = active.filter(task => task.dueDate === t).sort(sortByTimeThenOrder);
  const doneToday = state.tasks.filter(task => task.completed && task.completedAt && completedDayKey(task.completedAt) === t)
    .sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1));

  let headline = 'Планы на сегодня';
  let summary;
  if (stats.total === 0) {
    headline = 'Свободный день';
    summary = 'На сегодня ничего не запланировано. Добавьте первое дело — и день станет понятнее.';
  } else if (stats.remaining === 0) {
    headline = 'Всё готово!';
    summary = `Отличная работа: ${stats.done} ${plural(stats.done, ['задача', 'задачи', 'задач'])} позади. Можно отдохнуть или заглянуть в «Ближайшие 7 дней».`;
  } else {
    let text = `Осталось ${pluralTasks(stats.remaining)}`;
    if (stats.overdue > 0) {
      text += `, из них ${stats.overdue} ${plural(stats.overdue, ['просрочена', 'просрочены', 'просрочено'])}`;
    }
    text += `. Выполнено ${stats.done} из ${stats.total}.`;
    if (stats.focusMinutes > 0) text += ` Фокус сегодня: ${stats.focusMinutes} мин.`;
    summary = text;
  }

  let groupsHtml = '';
  if (overdue.length) {
    groupsHtml += `<section class="group">
      <div class="group-head">
        <h2 class="group-title overdue">${icon('alert')}Просрочено</h2>
        <span class="group-count">${overdue.length}</span>
        <span class="group-line"></span>
      </div>
      <div class="task-list">${overdue.map(task => taskRowHtml(task)).join('')}</div>
    </section>`;
  }
  if (todayTasks.length) {
    groupsHtml += `<section class="group">
      <div class="group-head">
        <h2 class="group-title">${icon('sun')}На сегодня</h2>
        <span class="group-count">${todayTasks.length}</span>
        <span class="group-line"></span>
        <button class="group-add" type="button" data-action="new-task" data-date="${t}" aria-label="Добавить задачу на сегодня" title="Добавить задачу на сегодня">${icon('plus')}</button>
      </div>
      <div class="task-list">${todayTasks.map(task => taskRowHtml(task)).join('')}</div>
    </section>`;
  }
  if (!overdue.length && !todayTasks.length) {
    if (doneToday.length) {
      groupsHtml += emptyStateHtml({
        iconName: 'check-circle', celebrate: true, title: 'На сегодня всё выполнено',
        text: 'Все запланированные задачи закрыты. Отличный результат — можно отдохнуть или добавить что-то ещё.',
        actionLabel: 'Добавить задачу', actionAttrs: `data-action="new-task" data-date="${t}"`
      });
    } else {
      groupsHtml += emptyStateHtml({
        iconName: 'sun', title: 'На сегодня задач нет',
        text: 'Добавьте первое дело в поле выше или нажмите «Задача» — расписание появится здесь.',
        actionLabel: 'Добавить задачу', actionAttrs: `data-action="new-task" data-date="${t}"`
      });
    }
  }

  if (doneToday.length) {
    const expanded = ui.showCompletedToday;
    groupsHtml += `<section class="done-today">
      <button class="done-toggle" type="button" data-action="toggle-done-today" aria-expanded="${expanded ? 'true' : 'false'}">
        ${icon('check-circle')}
        <span>Выполнено сегодня</span>
        <span class="done-count">${doneToday.length}</span>
        ${icon('chevron-down', 'chev')}
      </button>
      ${expanded ? `<div class="task-list">${doneToday.map(task => taskRowHtml(task, { showNotes: false })).join('')}</div>` : ''}
    </section>`;
  }

  return `<div class="main-inner page">
    <section class="today-hero" aria-label="Сводка на сегодня">
      <div class="hero-info">
        <span class="hero-eyebrow">${icon('sparkles')}${esc(greeting())} · ${esc(formatDayLong(t))}</span>
        <h2>${esc(headline)}</h2>
        <p>${esc(summary)}</p>
        <div class="hero-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${stats.pct}" aria-label="Прогресс дня"><span style="width:${stats.pct}%"></span></div>
      </div>
      <div class="hero-side">
        <div class="hero-ring" style="--p:${stats.pct}" aria-hidden="true">
          <div><strong>${stats.pct}%</strong><span>выполнено</span></div>
        </div>
        <button class="hero-focus" type="button" data-action="open-pomodoro">${icon('timer')}Сфокусироваться</button>
      </div>
    </section>
    ${quickAddHtml()}
    ${groupsHtml}
  </div>`;
}

/* ==========================================================================
   Входящие и пользовательский список
   ========================================================================== */
function renderListLikeView() {
  const list = currentListForView() || getList('inbox');
  const isInbox = ui.current.type === 'inbox';
  const items = state.tasks.filter(task => task.listId === list.id);
  const active = items.filter(task => !task.completed).sort(sortByOrder);
  const doneCount = items.length - active.length;

  let listHtml;
  if (active.length) {
    listHtml = `<section class="group">
      <div class="group-head">
        <h2 class="group-title">${icon(isInbox ? 'inbox' : 'list-checks')}Задачи</h2>
        <span class="group-count">${active.length}</span>
        <span class="group-line"></span>
      </div>
      <div class="task-list">${active.map(task => taskRowHtml(task, { showList: false, draggable: true })).join('')}</div>
    </section>`;
  } else if (isInbox) {
    listHtml = emptyStateHtml({
      iconName: 'inbox', title: 'Входящие пусты',
      text: 'Добавьте задачу в поле выше — потом её можно разложить по спискам. Или сразу укажите список через # в тексте задачи.',
    });
  } else {
    listHtml = emptyStateHtml({
      iconName: 'folder', title: 'В списке пока пусто',
      text: `Добавьте первую задачу в список «${list.name}» — она появится здесь.`,
    });
  }

  const footerNote = doneCount > 0
    ? `<div class="list-footer-note">${icon('check-circle')}<span>В этом списке уже выполнено: ${doneCount}. <button class="link-btn" type="button" data-action="nav" data-view="completed">Открыть выполненные</button></span></div>`
    : '';

  return `<div class="main-inner page">
    ${quickAddHtml()}
    ${listHtml}
    ${footerNote}
  </div>`;
}

/* ==========================================================================
   К покупке — список покупок
   ========================================================================== */
function shoppingItemHtml(item) {
  return `<li class="shopping-item ${item.done ? 'is-done' : ''}">
    <button class="shopping-check" type="button" data-action="shopping-toggle" data-id="${esc(item.id)}" role="checkbox" aria-checked="${item.done ? 'true' : 'false'}" aria-label="${item.done ? 'Вернуть в список покупок' : 'Отметить купленным'}: ${esc(item.title)}" title="${item.done ? 'Вернуть в список' : 'Уже куплено'}">${item.done ? icon('check') : ''}</button>
    <span class="shopping-title">${esc(item.title)}</span>
    <button class="icon-btn sm shopping-remove" type="button" data-action="shopping-remove" data-id="${esc(item.id)}" aria-label="Удалить товар: ${esc(item.title)}" title="Удалить">${icon('x')}</button>
  </li>`;
}

function renderShoppingView() {
  const items = Array.isArray(state.shopping) ? state.shopping : [];
  const toBuy = items.filter(item => !item.done);
  const bought = items.filter(item => item.done);
  const hasDraft = ui.shoppingDraft.trim().length > 0;

  const addForm = `<form class="quick-add shopping-add" id="shoppingForm" autocomplete="off">
    <div class="quick-add-row">
      <span class="quick-add-icon" aria-hidden="true">${icon('cart')}</span>
      <input class="quick-add-input" id="shoppingInput" type="text" maxlength="200" placeholder="Что купить? Например: молоко, хлеб, батарейки" value="${esc(ui.shoppingDraft)}" aria-label="Добавить товар в список покупок" autocomplete="off">
      <button class="quick-add-submit" id="shoppingSubmit" type="submit" ${hasDraft ? '' : 'disabled'} aria-label="Добавить товар">
        <span>Добавить</span>${icon('plus')}
      </button>
    </div>
    <div class="quick-add-foot"><span class="quick-hint">${icon('info')}<span>Отмечайте купленное галочкой — оно переедет в раздел «Куплено». Список хранится в вашем аккаунте.</span></span></div>
  </form>`;

  let body = '';
  if (!items.length) {
    body = emptyStateHtml({
      iconName: 'cart', title: 'Список покупок пуст',
      text: 'Напишите в поле выше, что нужно купить, и нажмите «Добавить». Купленные товары можно отмечать галочкой и убирать одной кнопкой.'
    });
  } else {
    let html = '';
    if (toBuy.length) {
      html += `<section class="group shopping-group">
        <div class="group-head">
          <h2 class="group-title">${icon('cart')}Нужно купить</h2>
          <span class="group-count">${toBuy.length}</span>
          <span class="group-line"></span>
        </div>
        <ul class="shopping-list">${toBuy.map(shoppingItemHtml).join('')}</ul>
      </section>`;
    } else {
      html += `<div class="shopping-all-done">${icon('check-circle')}<span>Всё из списка куплено — можно убрать покупки или добавить новые.</span></div>`;
    }
    if (bought.length) {
      html += `<section class="group shopping-group shopping-bought-group">
        <div class="group-head">
          <h2 class="group-title">${icon('check-circle')}Куплено</h2>
          <span class="group-count">${bought.length}</span>
          <span class="group-line"></span>
          <button class="btn btn-ghost btn-sm shopping-clear" type="button" data-action="shopping-clear-bought" aria-label="Убрать купленные товары" title="Убрать купленные товары">${icon('trash')}Очистить</button>
        </div>
        <ul class="shopping-list">${bought.map(shoppingItemHtml).join('')}</ul>
      </section>`;
    }
    body = html;
  }

  return `<div class="main-inner page shopping-page">
    ${addForm}
    ${body}
  </div>`;
}

/* ==========================================================================
   Ближайшие 7 дней
   ========================================================================== */
function renderUpcomingView() {
  const t = todayStr();
  const active = state.tasks.filter(task => !task.completed);
  const overdue = active.filter(task => task.dueDate && task.dueDate < t);

  let html = '';
  if (overdue.length) {
    html += `<div class="upcoming-overdue">
      ${icon('alert')}
      <span>Просрочено ${pluralTasks(overdue.length)} — они ждут вас во «Сегодня».</span>
      <button class="link-btn" type="button" data-action="go-today">Открыть «Сегодня» ${icon('arrow-right')}</button>
    </div>`;
  }

  for (let i = 1; i <= 7; i++) {
    const date = addDays(t, i);
    const d = parseDate(date);
    const tasks = active.filter(task => task.dueDate === date).sort(sortByTimeThenOrder);
    const title = i === 1 ? `Завтра, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]}` : formatDayLong(date);
    const sub = tasks.length
      ? `${pluralTasks(tasks.length)} · ${i === 1 ? capitalize(WEEKDAYS_FULL[d.getDay()]) : ''}`.replace(/ · $/, '')
      : 'Свободный день';
    html += `<section class="upcoming-day ${i === 1 ? 'is-today' : ''} ${tasks.length ? '' : 'is-empty'}">
      <div class="upcoming-day-head">
        <div class="upcoming-date"><strong>${d.getDate()}</strong><span>${WEEKDAYS_SHORT[d.getDay()]}</span></div>
        <div class="upcoming-day-title">
          <h3>${esc(title)}</h3>
          <p>${esc(sub)}</p>
        </div>
        <button class="group-add" type="button" data-action="new-task" data-date="${date}" aria-label="Добавить задачу на ${date}" title="Добавить задачу">${icon('plus')}</button>
      </div>
      ${tasks.length
        ? `<div class="task-list">${tasks.map(task => taskRowHtml(task, { showDate: false })).join('')}</div>`
        : `<p class="upcoming-empty-text">На этот день ничего не запланировано — можно добавить задачу кнопкой «+».</p>`}
    </section>`;
  }

  return `<div class="main-inner page">${html}</div>`;
}

/* ==========================================================================
   Календарь
   ========================================================================== */
function getWeekStart(dateStr) {
  const dow = (parseDate(dateStr).getDay() + 6) % 7;
  return addDays(dateStr, -dow);
}

function calChipHtml(task, query = '') {
  const list = getList(task.listId);
  const timeLabel = taskTimeLabel(task);
  return `<div class="cal-chip" draggable="true" data-cal-chip="true" data-action="edit-task" data-id="${esc(task.id)}" style="--list-color:${esc(list.color)}" role="button" tabindex="0" title="${esc(task.title)}${timeLabel ? ' · ' + esc(timeLabel) : ''}" aria-label="${esc(task.title)}${timeLabel ? ', ' + esc(timeLabel) : ''}">
    <span class="cal-chip-dot"></span>
    ${timeLabel ? `<span class="cal-chip-time">${esc(timeLabel)}</span>` : ''}
    <span class="cal-chip-title">${esc(task.title)}</span>
  </div>`;
}

/* Визуальный интервал задачи в недельной сетке: без времени окончания — 30 минут */
function taskVisualRange(task) {
  const start = timeToMinutes(task.dueTime);
  if (start == null) return null;
  const explicitEnd = timeToMinutes(task.dueEndTime);
  const dayEnd = 24 * 60;
  const end = explicitEnd != null && explicitEnd > start ? explicitEnd : Math.min(start + 30, dayEnd);
  return { start, end: Math.max(end, Math.min(start + 15, dayEnd)) };
}

/* Раскладываем пересекающиеся по времени задачи по параллельным «дорожкам» */
function layoutTimedTasks(tasks) {
  const items = tasks.map(task => {
    const range = taskVisualRange(task);
    return range ? { task, start: range.start, end: range.end, lane: 0, lanes: 1 } : null;
  }).filter(Boolean).sort((a, b) => (a.start - b.start) || (b.end - a.end) || (a.task.order - b.task.order));

  const result = [];
  let cluster = [];
  let clusterEnd = -1;
  const flush = () => {
    if (!cluster.length) return;
    const laneEnds = [];
    cluster.forEach(item => {
      let lane = laneEnds.findIndex(end => end <= item.start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.end);
      } else {
        laneEnds[lane] = item.end;
      }
      item.lane = lane;
    });
    const lanes = Math.max(1, laneEnds.length);
    cluster.forEach(item => {
      item.lanes = lanes;
      result.push(item);
    });
    cluster = [];
    clusterEnd = -1;
  };

  items.forEach(item => {
    if (cluster.length && item.start >= clusterEnd) flush();
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.end);
  });
  flush();
  result.sort((a, b) => (a.start - b.start) || (a.lane - b.lane));
  return result;
}

function weekBlockHtml(item, rangeStartMin) {
  const task = item.task;
  const list = getList(task.listId);
  const timeLabel = taskTimeLabel(task);
  const top = ((item.start - rangeStartMin) / 60) * CAL_WEEK_HOUR_PX;
  const height = Math.max(24, ((item.end - item.start) / 60) * CAL_WEEK_HOUR_PX);
  const compact = height < 42;
  return `<div class="cal-chip cal-week-block ${compact ? 'is-compact' : ''}" draggable="true" data-cal-chip="true" data-action="edit-task" data-id="${esc(task.id)}" style="--list-color:${esc(list.color)};--top:${top.toFixed(2)}px;--height:${height.toFixed(2)}px;--lane:${item.lane};--lanes:${item.lanes}" role="button" tabindex="0" title="${esc(task.title)}${timeLabel ? ' · ' + esc(timeLabel) : ''}" aria-label="${esc(task.title)}${timeLabel ? ', ' + esc(timeLabel) : ''}">
    ${timeLabel ? `<span class="cal-week-block-time">${esc(timeLabel)}</span>` : ''}
    <span class="cal-week-block-title">${esc(task.title)}</span>
  </div>`;
}

function renderCalendarView() {
  const t = todayStr();
  const selected = ui.selectedDate;
  const active = state.tasks.filter(task => !task.completed);
  const byDate = new Map();
  active.forEach(task => {
    if (!task.dueDate) return;
    if (!byDate.has(task.dueDate)) byDate.set(task.dueDate, []);
    byDate.get(task.dueDate).push(task);
  });
  byDate.forEach(arr => arr.sort(sortByTimeThenOrder));

  const isWeek = ui.calendarMode === 'week';
  let periodTitle;
  let weekHtml = '';
  let monthCellsHtml = '';

  if (isWeek) {
    const start = getWeekStart(selected);
    const end = addDays(start, 6);
    periodTitle = formatDateRange(start, end);
    const dates = [];
    for (let i = 0; i < 7; i++) dates.push(addDays(start, i));

    let minMinute = CAL_WEEK_DEFAULT_START * 60;
    let maxMinute = CAL_WEEK_DEFAULT_END * 60;
    dates.forEach(date => {
      (byDate.get(date) || []).forEach(task => {
        const range = taskVisualRange(task);
        if (!range) return;
        minMinute = Math.min(minMinute, Math.floor(range.start / 60) * 60);
        maxMinute = Math.max(maxMinute, Math.ceil(range.end / 60) * 60);
      });
    });
    const rangeStartHour = clamp(Math.floor(minMinute / 60), 0, 23);
    const rangeEndHour = clamp(Math.ceil(maxMinute / 60), rangeStartHour + 1, 24);
    const rangeStartMin = rangeStartHour * 60;
    const rangeEndMin = rangeEndHour * 60;
    const totalHours = rangeEndHour - rangeStartHour;
    const now = new Date();
    const nowMinute = now.getHours() * 60 + now.getMinutes();

    let headCells = '';
    let allDayCells = '';
    let cols = '';
    dates.forEach((date, i) => {
      const d = parseDate(date);
      const tasks = byDate.get(date) || [];
      const allDayTasks = tasks.filter(task => !task.dueTime);
      const timedItems = layoutTimedTasks(tasks.filter(task => task.dueTime));
      const stateClasses = `${date === selected ? 'selected' : ''} ${date === t ? 'today' : ''}`.trim();
      const isWeekend = i >= 5;

      headCells += `<div class="cal-cell week-headcell ${stateClasses}" data-action="cal-select" data-date="${date}" role="button" tabindex="0" aria-label="${esc(formatDayLong(date))}: ${pluralTasks(tasks.length)}">
        <span class="week-head-dow ${isWeekend ? 'weekend' : ''}">${WEEKDAYS_CAL[i].short}</span>
        <span class="cal-daynum">${d.getDate()}</span>
        ${date === t ? '<span class="cal-today-label">сегодня</span>' : ''}
      </div>`;

      allDayCells += `<div class="cal-cell week-allcell ${stateClasses}" data-action="cal-select" data-date="${date}" role="button" tabindex="0" aria-label="Задачи без времени: ${esc(formatDateShort(date, true))}">
        ${allDayTasks.map(task => calChipHtml(task)).join('')}
      </div>`;

      const nowTop = ((nowMinute - rangeStartMin) / 60) * CAL_WEEK_HOUR_PX;
      const showNow = date === t && nowMinute >= rangeStartMin && nowMinute <= rangeEndMin;
      cols += `<div class="cal-cell week-col ${stateClasses}" data-date="${date}" data-range-start="${rangeStartHour}" data-range-end="${rangeEndHour}" role="button" tabindex="0" aria-label="${esc(formatDayLong(date))}: ${pluralTasks(timedItems.length)}. Нажмите на свободное место, чтобы создать задачу на это время">
        ${timedItems.map(item => weekBlockHtml(item, rangeStartMin)).join('')}
        ${showNow ? `<span class="week-now-line" style="top:${nowTop.toFixed(2)}px" aria-hidden="true"></span>` : ''}
      </div>`;
    });

    let axisHtml = '';
    for (let h = rangeStartHour; h < rangeEndHour; h++) {
      const top = (h - rangeStartHour) * CAL_WEEK_HOUR_PX;
      axisHtml += `<span class="cal-hour-label" style="top:${top}px">${pad2(h)}:00</span>`;
    }

    weekHtml = `<div class="cal-week" style="--week-hour-h:${CAL_WEEK_HOUR_PX}px;--week-hours:${totalHours}">
      <div class="cal-week-sticky">
        <div class="cal-week-head">
          <div class="cal-week-corner">${icon('clock')}</div>
          ${headCells}
        </div>
        <div class="cal-week-allday">
          <div class="cal-week-allday-label">Весь день</div>
          ${allDayCells}
        </div>
      </div>
      <div class="cal-week-body">
        <div class="cal-week-axis" aria-hidden="true">${axisHtml}</div>
        ${cols}
      </div>
    </div>`;
  } else {
    const year = ui.calendarYear;
    const month = ui.calendarMonth;
    periodTitle = `${MONTHS_NOM[month]} ${year}`;
    const first = new Date(year, month, 1, 12);
    const offset = (first.getDay() + 6) % 7;
    const startDate = new Date(year, month, 1 - offset, 12);
    for (let i = 0; i < 42; i++) {
      const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i, 12);
      const date = toDateStr(d);
      const tasks = byDate.get(date) || [];
      const other = d.getMonth() !== month;
      const shown = tasks.slice(0, 2);
      const more = tasks.length - shown.length;
      monthCellsHtml += `<div class="cal-cell ${other ? 'other' : ''} ${date === selected ? 'selected' : ''} ${date === t ? 'today' : ''}" data-action="cal-select" data-date="${date}" role="button" tabindex="0" aria-label="${esc(formatDayLong(date))}: ${pluralTasks(tasks.length)}">
        <div class="cal-cell-top">
          <span class="cal-daynum">${d.getDate()}</span>
          ${date === t ? '<span class="cal-today-label">сегодня</span>' : ''}
        </div>
        <div class="cal-chips">${shown.map(task => calChipHtml(task)).join('')}</div>
        ${more > 0 ? `<span class="cal-more">+${more} ещё</span>` : ''}
      </div>`;
    }
  }

  const selectedTasks = (byDate.get(selected) || []);
  const allSelected = state.tasks.filter(task => task.dueDate === selected && task.completed);
  const allActiveForDate = selectedTasks.length;

  const dayPanelList = allActiveForDate
    ? selectedTasks.map(task => taskRowHtml(task, { showDate: false, showList: true, showNotes: true })).join('')
    : `<div class="day-panel-empty">${icon('calendar')}<p>На этот день пока ничего не запланировано. Добавьте задачу — и она появится в календаре.</p></div>`;

  const completedNote = allSelected.length
    ? `<div class="list-footer-note">${icon('check-circle')}<span>Выполнено в этот день: ${allSelected.length}</span></div>`
    : '';

  const gridHtml = isWeek
    ? `<div class="cal-scroll week-scroll">${weekHtml}</div>`
    : `<div class="cal-scroll">
        <div class="cal-weekdays">${WEEKDAYS_CAL.map(d => `<span class="${d.weekend ? 'weekend' : ''}">${d.short}</span>`).join('')}</div>
        <div class="cal-grid month">${monthCellsHtml}</div>
      </div>`;

  const hintText = isWeek
    ? 'Нажмите на свободное место в сетке недели или протяните мышью, чтобы создать задачу с интервалом времени. Карточки можно перетаскивать на другой день и время.'
    : 'Перетаскивайте карточки задач на другой день, чтобы изменить срок. Нажмите на день, чтобы открыть его план.';

  return `<div class="main-inner wide page">
    <div class="cal-toolbar">
      <div class="cal-nav">
        <button class="icon-btn" type="button" data-action="cal-prev" aria-label="${isWeek ? 'Предыдущая неделя' : 'Предыдущий месяц'}" title="${isWeek ? 'Предыдущая неделя' : 'Предыдущий месяц'}">${icon('chevron-left')}</button>
        <button class="btn btn-outline btn-sm" type="button" data-action="cal-today">Сегодня</button>
        <button class="icon-btn" type="button" data-action="cal-next" aria-label="${isWeek ? 'Следующая неделя' : 'Следующий месяц'}" title="${isWeek ? 'Следующая неделя' : 'Следующий месяц'}">${icon('chevron-right')}</button>
        <h2 class="cal-period">${esc(periodTitle)}</h2>
      </div>
      <div class="segmented" role="tablist" aria-label="Вид календаря">
        <button type="button" role="tab" aria-selected="${!isWeek ? 'true' : 'false'}" class="${!isWeek ? 'active' : ''}" data-action="cal-mode" data-mode="month">${icon('calendar')}Месяц</button>
        <button type="button" role="tab" aria-selected="${isWeek ? 'true' : 'false'}" class="${isWeek ? 'active' : ''}" data-action="cal-mode" data-mode="week">${icon('calendar-days')}Неделя</button>
      </div>
    </div>
    <div class="calendar-layout ${isWeek ? 'week-mode' : ''}">
      <section class="cal-card ${isWeek ? 'week-card' : ''}" aria-label="Сетка календаря">
        ${gridHtml}
      </section>
      <aside class="day-panel" aria-label="План на выбранный день">
        <div class="day-panel-head">
          <div>
            <span class="eyebrow">${selected === t ? 'Сегодня' : 'Выбранный день'}</span>
            <h3>${esc(formatDayLong(selected))}</h3>
          </div>
          <button class="icon-btn sm" type="button" data-action="new-task" data-date="${selected}" aria-label="Добавить задачу на этот день" title="Добавить задачу">${icon('plus')}</button>
        </div>
        <div class="day-panel-list">${dayPanelList}</div>
        ${completedNote}
        <div class="day-panel-foot">
          <button class="btn btn-soft btn-block" type="button" data-action="new-task" data-date="${selected}">${icon('plus')}Добавить задачу на этот день</button>
        </div>
      </aside>
    </div>
    <div class="cal-hint">${icon('info')}<span>${esc(hintText)}</span></div>
  </div>`;
}

/* ==========================================================================
   Все задачи
   ========================================================================== */
const ALL_FILTERS = {
  all: { label: 'Все', test: () => true },
  today: { label: 'На сегодня', test: (task, t) => !!task.dueDate && task.dueDate <= t },
  overdue: { label: 'Просрочено', test: (task, t) => !!task.dueDate && task.dueDate < t },
  nodate: { label: 'Без даты', test: (task) => !task.dueDate },
  high: { label: 'Важные', test: (task) => task.priority === 3 }
};

function renderAllTasksView() {
  const t = todayStr();
  const active = state.tasks.filter(task => !task.completed);
  const completedCount = state.tasks.length - active.length;
  if (!ALL_FILTERS[ui.allFilter]) ui.allFilter = 'all';

  const filterBar = Object.entries(ALL_FILTERS).map(([key, def]) => {
    const count = active.filter(task => def.test(task, t)).length;
    return `<button class="filter-chip ${ui.allFilter === key ? 'active' : ''}" type="button" data-action="all-filter" data-filter="${key}" aria-pressed="${ui.allFilter === key ? 'true' : 'false'}">${esc(def.label)}<span class="filter-count">${count}</span></button>`;
  }).join('');

  let content = '';
  const filtered = active.filter(task => ALL_FILTERS[ui.allFilter].test(task, t));

  if (!filtered.length) {
    if (ui.allFilter === 'all') {
      if (completedCount > 0) {
        content = emptyStateHtml({
          iconName: 'check-circle', celebrate: true, title: 'Все задачи выполнены',
          text: 'Отличная работа! Активных задач не осталось — можно добавить новые или заглянуть в выполненные.',
          actionLabel: 'Добавить задачу', actionAttrs: 'data-action="new-task"'
        });
      } else {
        content = emptyStateHtml({
          iconName: 'list-checks', title: 'Задач пока нет',
          text: 'Добавьте первую задачу — она появится здесь и в нужном представлении.',
          actionLabel: 'Добавить задачу', actionAttrs: 'data-action="new-task"'
        });
      }
    } else {
      content = emptyStateHtml({
        iconName: 'search', compact: true, title: 'Ничего не найдено',
        text: 'В этой категории пока нет задач. Попробуйте выбрать другой фильтр.'
      });
    }
  } else if (ui.allFilter !== 'all') {
    const sorted = [...filtered];
    if (ui.allFilter === 'nodate') sorted.sort(sortByOrder);
    else {
      sorted.sort((a, b) => {
        const ad = a.dueDate || '9999-12-31';
        const bd = b.dueDate || '9999-12-31';
        if (ad !== bd) return ad < bd ? -1 : 1;
        return sortByTimeThenOrder(a, b);
      });
    }
    content = `<section class="group">
      <div class="group-head">
        <h2 class="group-title">${esc(ALL_FILTERS[ui.allFilter].label)}</h2>
        <span class="group-count">${sorted.length}</span>
        <span class="group-line"></span>
      </div>
      <div class="task-list">${sorted.map(task => taskRowHtml(task)).join('')}</div>
    </section>`;
  } else {
    const overdue = filtered.filter(task => task.dueDate && task.dueDate < t)
      .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : sortByTimeThenOrder(a, b)));
    const today = filtered.filter(task => task.dueDate === t).sort(sortByTimeThenOrder);
    const upcoming = filtered.filter(task => task.dueDate && task.dueDate > t)
      .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : sortByTimeThenOrder(a, b)));
    const noDate = filtered.filter(task => !task.dueDate).sort(sortByOrder);
    const groups = [
      { title: 'Просрочено', iconName: 'alert', cls: 'overdue', items: overdue },
      { title: 'Сегодня', iconName: 'sun', cls: '', items: today },
      { title: 'Предстоящие', iconName: 'calendar-days', cls: '', items: upcoming },
      { title: 'Без даты', iconName: 'inbox', cls: '', items: noDate }
    ].filter(g => g.items.length);
    content = groups.map(group => `<section class="group">
      <div class="group-head">
        <h2 class="group-title ${group.cls}">${icon(group.iconName)}${esc(group.title)}</h2>
        <span class="group-count">${group.items.length}</span>
        <span class="group-line"></span>
      </div>
      <div class="task-list">${group.items.map(task => taskRowHtml(task)).join('')}</div>
    </section>`).join('');
  }

  return `<div class="main-inner page">
    <div class="filter-bar" role="group" aria-label="Фильтры задач">${filterBar}</div>
    ${content}
  </div>`;
}

/* ==========================================================================
   Выполненные
   ========================================================================== */
function renderCompletedView() {
  const completed = state.tasks.filter(task => task.completed)
    .sort((a, b) => ((a.completedAt || '') < (b.completedAt || '') ? 1 : -1));
  const todayDone = completed.filter(task => task.completedAt && completedDayKey(task.completedAt) === todayStr()).length;

  if (!completed.length) {
    return `<div class="main-inner page">
      ${emptyStateHtml({
        iconName: 'check-circle', title: 'Пока ничего не выполнено',
        text: 'Отмечайте задачи галочкой — они появятся здесь. Любую задачу можно вернуть в работу или удалить.'
      })}
    </div>`;
  }

  const groups = new Map();
  completed.forEach(task => {
    const key = completedDayKey(task.completedAt) || 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(task);
  });

  const groupsHtml = [...groups.entries()].map(([key, items]) => {
    let label;
    const delta = key === 'unknown' ? null : diffDays(key, todayStr());
    if (delta === 0) label = 'Сегодня';
    else if (delta === -1) label = 'Вчера';
    else if (delta !== null) label = formatDateShort(key, true);
    else label = 'Ранее';
    return `<section class="group">
      <div class="group-head">
        <h2 class="group-title">${icon('check-circle')}${esc(label)}</h2>
        <span class="group-count">${items.length}</span>
        <span class="group-line"></span>
      </div>
      <div class="task-list">${items.map(task => taskRowHtml(task, { showNotes: false })).join('')}</div>
    </section>`;
  }).join('');

  return `<div class="main-inner page">
    <div class="view-tools">
      <span class="view-tools-note">${pluralTasks(completed.length)} · ${todayDone} сегодня</span>
      <button class="btn btn-ghost btn-sm btn-danger-ghost" type="button" data-action="clear-completed">${icon('trash')}Очистить выполненные</button>
    </div>
    ${groupsHtml}
  </div>`;
}

/* ==========================================================================
   Поиск
   ========================================================================== */
function renderSearchView() {
  const results = getSearchResults();
  const q = ui.searchQuery.trim();
  if (!results.length) {
    return `<div class="main-inner page">
      ${emptyStateHtml({
        iconName: 'search', title: 'Ничего не найдено',
        text: `По запросу «${q}» задач нет. Попробуйте изменить формулировку или проверить раскладку клавиатуры.`
      })}
    </div>`;
  }
  const activeResults = results.filter(task => !task.completed);
  const doneResults = results.filter(task => task.completed);
  let html = `<div class="main-inner page">
    <p class="search-summary">Результаты поиска по запросу <strong>«${esc(q)}»</strong>: ${pluralTasks(results.length)}</p>`;
  if (activeResults.length) {
    html += `<section class="group" style="margin-top:8px">
      <div class="group-head">
        <h2 class="group-title">${icon('target')}Активные</h2>
        <span class="group-count">${activeResults.length}</span>
        <span class="group-line"></span>
      </div>
      <div class="task-list">${activeResults.map(task => taskRowHtml(task, { highlight: q })).join('')}</div>
    </section>`;
  }
  if (doneResults.length) {
    html += `<section class="group">
      <div class="group-head">
        <h2 class="group-title">${icon('check-circle')}Выполненные</h2>
        <span class="group-count">${doneResults.length}</span>
        <span class="group-line"></span>
      </div>
      <div class="task-list">${doneResults.map(task => taskRowHtml(task, { highlight: q, showNotes: false })).join('')}</div>
    </section>`;
  }
  html += '</div>';
  return html;
}

/* ==========================================================================
   Главный рендер
   ========================================================================== */
function renderMain() {
  if (ui.current.type === 'list' && !state.lists.some(list => list.id === ui.current.id)) {
    ui.current = { type: 'inbox' };
  }

  let html;
  if (isSearchActive()) {
    html = renderSearchView();
  } else {
    switch (ui.current.type) {
      case 'today': html = renderTodayView(); break;
      case 'inbox':
      case 'list': html = renderListLikeView(); break;
      case 'upcoming': html = renderUpcomingView(); break;
      case 'calendar': html = renderCalendarView(); break;
      case 'shopping': html = renderShoppingView(); break;
      case 'all': html = renderAllTasksView(); break;
      case 'completed': html = renderCompletedView(); break;
      default: ui.current = { type: 'today' }; html = renderTodayView();
    }
  }

  els.main.innerHTML = html;
  updateTopbar();

  if (ui.focusAfterRender) {
    const target = document.querySelector(ui.focusAfterRender);
    ui.focusAfterRender = null;
    if (target) {
      target.focus({ preventScroll: false });
      if (target.tagName === 'INPUT' && target.type !== 'date' && target.type !== 'time' && typeof target.setSelectionRange === 'function') {
        const len = target.value.length;
        try { target.setSelectionRange(len, len); } catch (err) { /* ignore */ }
      }
    }
  }
}

function renderAll(options = {}) {
  renderSidebar();
  renderMain();
  if (options.keepSearch) {
    // renderMain уже обновил топбар; при необходимости просто оставляем ввод как есть
  }
  if (ui.pomodoroOpen) renderPomodoro();
}
