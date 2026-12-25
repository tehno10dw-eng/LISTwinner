/* ==========================================================================
   Тик-Так — модальные окна, Помодоро и тосты
   ========================================================================== */
'use strict';

/* ==========================================================================
   Помодоро: состояние и отрисовка
   ========================================================================== */
const POMO_MODE_LABEL = { work: 'Фокус', short: 'Короткий перерыв', long: 'Длинный перерыв' };
const POMO_CAPTION = { work: 'Время работать', short: 'Короткий перерыв', long: 'Длинный перерыв' };
const POMO_RING_LENGTH = 2 * Math.PI * 104;

const pomo = {
  mode: 'work',
  remaining: 25 * 60,
  running: false,
  endsAt: null,
  taskId: null,
  cycle: 0
};

function modeDurationSec(mode) {
  const durations = (state && state.settings && state.settings.pomodoro) || { work: 25, short: 5, long: 15 };
  return (durations[mode] || 25) * 60;
}

function formatPomoTime(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
}

function resetPomodoroRuntime() {
  pomo.running = false;
  pomo.endsAt = null;
  pomo.mode = 'work';
  pomo.remaining = modeDurationSec('work');
  pomo.taskId = null;
  pomo.cycle = 0;
}

function pomoSelectTasks() {
  return state.tasks
    .filter(task => !task.completed)
    .slice()
    .sort((a, b) => {
      const ad = a.dueDate || '9999-12-31';
      const bd = b.dueDate || '9999-12-31';
      if (ad !== bd) return ad < bd ? -1 : 1;
      if (a.dueDate) return sortByTimeThenOrder(a, b);
      return sortByOrder(a, b);
    });
}

function renderPomodoro(focusMain = false) {
  if (!ui.pomodoroOpen) {
    els.drawerRoot.innerHTML = '';
    return;
  }

  if (pomo.taskId && !state.tasks.some(task => task.id === pomo.taskId && !task.completed)) {
    pomo.taskId = null;
  }

  const duration = modeDurationSec(pomo.mode);
  const progress = clamp(1 - pomo.remaining / duration, 0, 1);
  const offset = POMO_RING_LENGTH * progress;
  const tasks = pomoSelectTasks();
  const focus = state.stats.focus[todayStr()] || { sessions: 0, minutes: 0 };

  let tip;
  if (pomo.mode === 'work') {
    const inCycle = pomo.cycle % 4;
    tip = inCycle > 0
      ? `Сессий фокуса в цикле: ${inCycle} из 4. После четвёртой — длинный перерыв.`
      : 'После четырёх сессий фокуса — длинный перерыв. Напоминание придёт по окончании таймера.';
  } else if (pomo.mode === 'short') {
    tip = 'Разомнитесь, выпейте воды и отвлекитесь от экрана.';
  } else {
    tip = 'Полноценный отдых помогает сохранить концентрацию до конца дня.';
  }

  const options = tasks.map(task => {
    const suffix = task.dueDate ? ` · ${formatRelativeDay(task.dueDate).toLowerCase()}` : '';
    return `<option value="${esc(task.id)}" ${task.id === pomo.taskId ? 'selected' : ''}>${esc(task.title)}${esc(suffix)}</option>`;
  }).join('');

  els.drawerRoot.innerHTML = `
    <div class="drawer-backdrop" data-action="close-pomodoro"></div>
    <aside class="pomo-drawer" data-mode="${pomo.mode}" role="dialog" aria-modal="true" aria-labelledby="pomoTitle">
      <div class="pomo-head">
        <div>
          <span class="eyebrow">Таймер фокуса</span>
          <h2 id="pomoTitle">Помодоро</h2>
        </div>
        <button class="icon-btn sm" type="button" data-action="close-pomodoro" aria-label="Закрыть таймер" title="Закрыть">${icon('x')}</button>
      </div>
      <div class="pomo-modes" role="tablist" aria-label="Режим таймера">
        ${['work', 'short', 'long'].map(mode => `<button class="pomo-mode ${pomo.mode === mode ? 'active' : ''}" type="button" role="tab" aria-selected="${pomo.mode === mode ? 'true' : 'false'}" data-action="pomo-mode" data-mode="${mode}">${esc(POMO_MODE_LABEL[mode])}</button>`).join('')}
      </div>
      <div class="pomo-ring-wrap">
        <svg class="pomo-ring" viewBox="0 0 240 240" aria-hidden="true">
          <circle class="ring-bg" cx="120" cy="120" r="104"></circle>
          <circle class="ring-fg" cx="120" cy="120" r="104" stroke-dasharray="${POMO_RING_LENGTH.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>
        </svg>
        <div class="pomo-center">
          <div class="pomo-time" data-pomo-time role="timer" aria-live="off">${formatPomoTime(pomo.remaining)}</div>
          <div class="pomo-phase">${esc(POMO_CAPTION[pomo.mode])}</div>
        </div>
      </div>
      <div class="pomo-controls">
        <button class="pomo-ctrl" type="button" data-action="pomo-reset" aria-label="Сбросить таймер" title="Сбросить">${icon('reset')}</button>
        <button class="pomo-ctrl main" type="button" data-action="pomo-toggle" aria-label="${pomo.running ? 'Пауза' : 'Запустить таймер'}" title="${pomo.running ? 'Пауза' : 'Запустить'}">${icon(pomo.running ? 'pause' : 'play')}</button>
        <button class="pomo-ctrl" type="button" data-action="pomo-skip" aria-label="Пропустить этап" title="Пропустить этап">${icon('skip')}</button>
      </div>
      <div class="pomo-task-field">
        <label class="field-label" for="pomoTaskSelect">${icon('target')}Над какой задачей работаете?</label>
        <select class="select" id="pomoTaskSelect" data-pomo-task>
          <option value="" ${pomo.taskId ? '' : 'selected'}>Без привязки к задаче</option>
          ${options}
        </select>
      </div>
      <p class="pomo-tip">${esc(tip)}</p>
      <div class="pomo-stats">
        <div class="pomo-stat">
          <strong>${focus.sessions}</strong>
          <span>${esc(plural(focus.sessions, ['сессия', 'сессии', 'сессий']))} сегодня</span>
        </div>
        <div class="pomo-stat">
          <strong>${focus.minutes} мин</strong>
          <span>${esc(plural(focus.minutes, ['минута', 'минуты', 'минут']))} фокуса</span>
        </div>
      </div>
      <div class="pomo-foot">
        <button class="link-btn" type="button" data-action="open-settings">${icon('settings')}Настроить длительность</button>
      </div>
    </aside>`;

  if (focusMain) {
    const btn = els.drawerRoot.querySelector('.pomo-ctrl.main');
    if (btn) btn.focus({ preventScroll: true });
  }
}

function updatePomoDisplays() {
  const time = formatPomoTime(pomo.remaining);
  document.querySelectorAll('[data-pomo-time]').forEach(el => { el.textContent = time; });
  const duration = modeDurationSec(pomo.mode);
  const ring = document.querySelector('.pomo-ring .ring-fg');
  if (ring) {
    const offset = POMO_RING_LENGTH * clamp(1 - pomo.remaining / duration, 0, 1);
    ring.style.strokeDashoffset = offset.toFixed(2);
  }
  const side = els.sidebar.querySelector('[data-pomo-side]');
  if (side) {
    side.textContent = pomo.running
      ? `${POMO_MODE_LABEL[pomo.mode]} · ${time}`
      : `Пауза · ${time}`;
  }
}

/* ==========================================================================
   Тосты
   ========================================================================== */
function dismissToast(id) {
  const el = els.toastRoot.querySelector(`[data-toast-id="${id}"]`);
  if (!el || el.classList.contains('leaving')) return;
  if (el._timer) clearTimeout(el._timer);
  el.classList.add('leaving');
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 210);
}

function showToast(message, opts = {}) {
  const { type = 'default', actionLabel = null, onAction = null, duration = 4600 } = opts;
  const id = uid('toast');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.dataset.toastId = id;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const iconName = type === 'success' ? 'check-circle' : type === 'error' ? 'alert' : type === 'reminder' ? 'bell' : 'info';
  el.innerHTML = `<span class="toast-icon">${icon(iconName)}</span>
    <span class="toast-message">${esc(message)}</span>
    ${actionLabel ? `<button class="toast-action" type="button">${esc(actionLabel)}</button>` : ''}`;
  if (actionLabel) {
    el.querySelector('.toast-action').addEventListener('click', () => {
      dismissToast(id);
      if (typeof onAction === 'function') onAction();
    });
  }
  // Не копим больше трёх сообщений
  while (els.toastRoot.children.length >= 3) {
    const first = els.toastRoot.firstElementChild;
    if (first._timer) clearTimeout(first._timer);
    first.remove();
  }
  els.toastRoot.appendChild(el);
  el._timer = setTimeout(() => dismissToast(id), duration);
}

/* ==========================================================================
   Модальные окна: общая отрисовка
   ========================================================================== */
function renderModal() {
  const modal = ui.modal;
  if (!modal) {
    els.modalRoot.innerHTML = '';
    return;
  }
  let html = '';
  if (modal.type === 'editor') html = editorModalHtml(modal);
  else if (modal.type === 'list') html = listModalHtml(modal);
  else if (modal.type === 'settings') html = settingsModalHtml();
  else if (modal.type === 'password') html = passwordModalHtml();
  else if (modal.type === 'confirm') html = confirmModalHtml(modal);
  els.modalRoot.innerHTML = html;

  requestAnimationFrame(() => {
    const target = els.modalRoot.querySelector('[data-autofocus]');
    if (target && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
      if (target.tagName === 'INPUT' && target.type === 'text' && typeof target.setSelectionRange === 'function') {
        const len = target.value.length;
        try { target.setSelectionRange(len, len); } catch (err) { /* ignore */ }
      }
    }
  });
}

function openModal(modal) {
  ui.modal = modal;
  renderModal();
}

function closeModal() {
  ui.modal = null;
  renderModal();
}

/* ==========================================================================
   Редактор задачи
   ========================================================================== */
function defaultNewTaskDraft(defaults = {}) {
  return {
    title: '',
    notes: '',
    listId: defaults.listId || 'inbox',
    dueDate: defaults.dueDate || null,
    dueTime: defaults.dueTime || null,
    dueEndTime: defaults.dueEndTime || null,
    priority: [0, 1, 2, 3].includes(defaults.priority) ? defaults.priority : 0,
    recurrence: 'none',
    reminder: 'none',
    subtasks: []
  };
}

function openEditor(taskId, defaults = {}) {
  let draft;
  if (taskId) {
    const task = findTask(taskId);
    if (!task) return;
    draft = {
      title: task.title,
      notes: task.notes,
      listId: task.listId,
      dueDate: task.dueDate,
      dueTime: task.dueTime,
      dueEndTime: task.dueEndTime || null,
      priority: task.priority,
      recurrence: task.recurrence,
      reminder: task.reminder,
      subtasks: task.subtasks.map(s => ({ ...s }))
    };
  } else {
    draft = defaultNewTaskDraft(defaults);
    if (!state.lists.some(l => l.id === draft.listId)) draft.listId = 'inbox';
  }
  if (!draft.dueDate || !draft.dueTime) draft.reminder = 'none';
  if (!draft.dueTime || !draft.dueEndTime || draft.dueEndTime <= draft.dueTime) draft.dueEndTime = null;
  ui.modal = { type: 'editor', taskId: taskId || null, draft };
  renderModal();
}

function priorityButtonsHtml(priority) {
  return [0, 1, 2, 3].map(value => `<button class="priority-opt ${priority === value ? 'active' : ''}" type="button" data-editor-priority="${value}" aria-pressed="${priority === value ? 'true' : 'false'}">${icon('flag')}<span>${esc(PRIORITY_SHORT[value])}</span></button>`).join('');
}

function editorSubtasksInner(draft) {
  const total = draft.subtasks.length;
  const done = draft.subtasks.filter(s => s.done).length;
  const rows = draft.subtasks.map(s => `<div class="subtask-row ${s.done ? 'is-done' : ''}" data-subtask-id="${esc(s.id)}">
    <button class="subtask-check ${s.done ? 'done' : ''}" type="button" data-action="subtask-toggle" data-id="${esc(s.id)}" aria-label="${s.done ? 'Снять отметку' : 'Отметить выполненной'}: ${esc(s.title)}" aria-pressed="${s.done ? 'true' : 'false'}">${icon('check')}</button>
    <span class="subtask-text">${esc(s.title)}</span>
    <button class="subtask-remove" type="button" data-action="subtask-remove" data-id="${esc(s.id)}" aria-label="Удалить подзадачу: ${esc(s.title)}" title="Удалить подзадачу">${icon('x')}</button>
  </div>`).join('');
  return `<div class="subtask-head">
      <span class="field-label" style="margin-bottom:0">${icon('list-checks')}Подзадачи<span class="optional">${total ? '' : ' — необязательно'}</span></span>
      <span class="subtask-progress">${total ? `Выполнено ${done} из ${total}` : ''}</span>
    </div>
    ${total ? `<div class="subtask-list">${rows}</div>` : '<div class="subtask-empty">Разбейте большую задачу на маленькие шаги.</div>'}
    <div class="subtask-add-row">
      <input class="input" id="subtaskInput" type="text" maxlength="200" placeholder="Добавить подзадачу…" autocomplete="off" aria-label="Новая подзадача">
      <button class="btn btn-outline" type="button" data-action="subtask-add">${icon('plus')}Добавить</button>
    </div>`;
}

function refreshEditorSubtasks(focusInput = false) {
  if (!ui.modal || ui.modal.type !== 'editor') return;
  const block = document.getElementById('subtaskBlock');
  if (!block) return;
  block.innerHTML = editorSubtasksInner(ui.modal.draft);
  if (focusInput) {
    const input = document.getElementById('subtaskInput');
    if (input) input.focus();
  }
}

function editorModalHtml(modal) {
  const draft = modal.draft;
  const isEdit = !!modal.taskId;
  const reminderDisabled = !(draft.dueDate && draft.dueTime);
  const reminderHint = reminderDisabled
    ? 'Чтобы включить напоминание, укажите дату и время.'
    : 'Напоминание сработает, пока приложение открыто в браузере.';

  return `<div class="modal-backdrop" data-action="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <div class="modal-head">
        <div>
          <span class="eyebrow">${isEdit ? 'Задача' : 'Новое дело'}</span>
          <h2 id="modalTitle">${isEdit ? 'Редактировать задачу' : 'Новая задача'}</h2>
        </div>
        <button class="icon-btn sm" type="button" data-action="close-modal" aria-label="Закрыть окно" title="Закрыть">${icon('x')}</button>
      </div>
      <form id="editorForm" novalidate autocomplete="off">
        <div class="modal-body">
          <div class="editor-grid">
            <div class="field span-2">
              <label class="field-label" for="editorTitle">Название</label>
              <input class="input title-input" id="editorTitle" type="text" maxlength="300" placeholder="Например: подготовить презентацию" value="${esc(draft.title)}" data-autofocus aria-describedby="titleError">
              <div class="field-error" id="titleError" role="alert"></div>
            </div>
            <div class="field span-2">
              <label class="field-label" for="editorNotes">${icon('note')}Заметки<span class="optional">— необязательно</span></label>
              <textarea class="textarea editor-notes" id="editorNotes" maxlength="5000" placeholder="Подробности, ссылки, что не забыть…">${esc(draft.notes)}</textarea>
            </div>
            <div class="field">
              <label class="field-label" for="editorList">${icon('folder')}Список</label>
              <select class="select" id="editorList">
                ${state.lists.map(list => `<option value="${esc(list.id)}" ${list.id === draft.listId ? 'selected' : ''}>${esc(list.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label class="field-label" for="editorRecurrence">${icon('repeat')}Повтор</label>
              <select class="select" id="editorRecurrence">
                ${RULES.map(rule => `<option value="${rule}" ${rule === draft.recurrence ? 'selected' : ''}>${esc(RULE_LABEL[rule])}</option>`).join('')}
              </select>
            </div>
            <div class="field span-2">
              <div class="editor-schedule">
                <div class="field">
                  <label class="field-label" for="editorDate">${icon('calendar')}Дата</label>
                  <input class="input" id="editorDate" type="date" value="${esc(draft.dueDate || '')}">
                </div>
                <div class="field">
                  <label class="field-label" for="editorTime">${icon('clock')}Начало</label>
                  <input class="input" id="editorTime" type="time" value="${esc(draft.dueTime || '')}" aria-describedby="timeRangeError">
                </div>
                <div class="field">
                  <label class="field-label" for="editorEndTime">${icon('clock')}Конец</label>
                  <input class="input" id="editorEndTime" type="time" value="${esc(draft.dueEndTime || '')}" aria-describedby="timeRangeError">
                </div>
              </div>
              <div class="field-error" id="timeRangeError" role="alert"></div>
            </div>
            <div class="date-quick span-2" aria-label="Быстрый выбор даты">
              <button class="date-chip" type="button" data-editor-date="today">Сегодня</button>
              <button class="date-chip" type="button" data-editor-date="tomorrow">Завтра</button>
              <button class="date-chip" type="button" data-editor-date="week">Через неделю</button>
              <button class="date-chip" type="button" data-editor-date="clear">${icon('x')}Без даты</button>
            </div>
            <div class="field span-2">
              <span class="field-label" id="priorityLabel">${icon('flag')}Приоритет</span>
              <div class="priority-seg" role="group" aria-labelledby="priorityLabel">${priorityButtonsHtml(draft.priority)}</div>
            </div>
            <div class="field span-2">
              <label class="field-label" for="editorReminder">${icon('bell')}Напоминание</label>
              <select class="select" id="editorReminder" ${reminderDisabled ? 'disabled' : ''}>
                ${REMINDERS.map(r => `<option value="${r.value}" ${r.value === (reminderDisabled ? 'none' : draft.reminder) ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
              </select>
              <div class="editor-hint" id="reminderHint">${icon('info')}<span>${esc(reminderHint)}</span></div>
            </div>
            <div class="field span-2" id="subtaskBlock">${editorSubtasksInner(draft)}</div>
          </div>
        </div>
        <div class="modal-foot">
          ${isEdit ? `<button class="btn btn-icon-danger" type="button" data-action="delete-task-editor" aria-label="Удалить задачу" title="Удалить задачу">${icon('trash')}</button>` : '<span></span>'}
          <div class="modal-foot-right">
            <button class="btn btn-ghost" type="button" data-action="close-modal">Отмена</button>
            <button class="btn btn-primary" type="submit">${icon('check')}${isEdit ? 'Сохранить' : 'Создать задачу'}</button>
          </div>
        </div>
      </form>
    </div>
  </div>`;
}

/* ==========================================================================
   Список: создание и редактирование
   ========================================================================== */
function openListModal(listId = null) {
  if (listId) {
    const list = state.lists.find(l => l.id === listId);
    if (!list || list.id === 'inbox') return;
    ui.modal = { type: 'list', listId, name: list.name, color: list.color };
  } else {
    const used = new Set(state.lists.map(l => l.color));
    const color = LIST_COLORS.find(c => !used.has(c)) || LIST_COLORS[state.lists.length % LIST_COLORS.length];
    ui.modal = { type: 'list', listId: null, name: '', color };
  }
  renderModal();
}

function listModalHtml(modal) {
  const isEdit = !!modal.listId;
  return `<div class="modal-backdrop" data-action="modal-backdrop">
    <div class="modal sm" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <div class="modal-head">
        <div>
          <span class="eyebrow">Списки</span>
          <h2 id="modalTitle">${isEdit ? 'Изменить список' : 'Новый список'}</h2>
        </div>
        <button class="icon-btn sm" type="button" data-action="close-modal" aria-label="Закрыть окно" title="Закрыть">${icon('x')}</button>
      </div>
      <form id="listForm" novalidate autocomplete="off">
        <div class="modal-body">
          <div class="field">
            <label class="field-label" for="listName">Название</label>
            <input class="input" id="listName" type="text" maxlength="40" placeholder="Например: Проекты" value="${esc(modal.name)}" data-autofocus aria-describedby="listError">
            <div class="field-error" id="listError" role="alert"></div>
          </div>
          <div class="field" style="margin-top:14px">
            <span class="field-label" id="listColorLabel">Цвет</span>
            <div class="color-swatches" role="group" aria-labelledby="listColorLabel">
              ${LIST_COLORS.map(color => `<button class="color-swatch ${modal.color === color ? 'active' : ''}" type="button" style="--swatch:${color}" data-action="list-color" data-color="${color}" aria-label="Выбрать цвет ${color}" aria-pressed="${modal.color === color ? 'true' : 'false'}">${icon('check')}</button>`).join('')}
            </div>
          </div>
        </div>
        <div class="modal-foot">
          ${isEdit ? `<button class="btn btn-icon-danger" type="button" data-action="delete-list" aria-label="Удалить список" title="Удалить список">${icon('trash')}</button>` : '<span></span>'}
          <div class="modal-foot-right">
            <button class="btn btn-ghost" type="button" data-action="close-modal">Отмена</button>
            <button class="btn btn-primary" type="submit">${icon('check')}${isEdit ? 'Сохранить' : 'Создать список'}</button>
          </div>
        </div>
      </form>
    </div>
  </div>`;
}

/* ==========================================================================
   Настройки
   ========================================================================== */
function notifyStatusHtml() {
  if (!('Notification' in window)) {
    return `<span class="notify-status warn">${icon('info')}Браузер не поддерживает уведомления</span>`;
  }
  const permission = Notification.permission;
  if (permission === 'granted') {
    return `<span class="notify-status ok">${icon('check-circle')}Уведомления включены</span>`;
  }
  if (permission === 'denied') {
    return `<span class="notify-status warn">${icon('alert')}Уведомления запрещены в настройках браузера</span>`;
  }
  return `<span class="notify-status">${icon('bell')}Уведомления пока не включены</span>
    <button class="btn btn-outline btn-sm" type="button" data-action="request-notifications">${icon('bell')}Разрешить</button>`;
}

function refreshNotifyStatus() {
  const row = document.getElementById('notifyStatusRow');
  if (row) row.innerHTML = notifyStatusHtml();
}

function openSettings() {
  ui.modal = { type: 'settings' };
  renderModal();
}

function accountSettingsHtml() {
  const user = currentUser;
  if (!user) return '';
  const created = formatAccountDate(user.createdAt);
  const changed = formatAccountDate(user.passwordChangedAt);
  return `<section class="settings-section">
    <div class="settings-title">${icon('user')}Аккаунт</div>
    <div class="account-card">
      <span class="avatar avatar-lg" aria-hidden="true">${esc(userInitials(user.name))}</span>
      <div class="account-info">
        <strong>${esc(user.name)}</strong>
        <span>@${esc(user.login)}${created ? ` · в list с ${esc(created)}` : ''}</span>
      </div>
    </div>
    <p class="settings-desc">Вы вошли в локальный аккаунт. ${changed ? `Пароль изменялся ${esc(changed)}.` : 'Пароль не менялся с момента регистрации.'} У каждого аккаунта свои задачи, списки и настройки.</p>
    <div class="data-actions">
      <button class="btn btn-outline" type="button" data-action="change-password">${icon('lock')}Сменить пароль</button>
      <button class="btn btn-outline btn-danger-ghost" type="button" data-action="logout">${icon('logout')}Выйти</button>
    </div>
  </section>`;
}

function settingsModalHtml() {
  const s = state.settings;
  const themes = [
    { value: 'light', label: 'Светлая', iconName: 'sun' },
    { value: 'dark', label: 'Тёмная', iconName: 'moon' },
    { value: 'system', label: 'Системная', iconName: 'monitor' }
  ];
  return `<div class="modal-backdrop" data-action="modal-backdrop">
    <form class="modal md" id="settingsForm" role="dialog" aria-modal="true" aria-labelledby="modalTitle" novalidate autocomplete="off">
      <div class="modal-head">
        <div>
          <span class="eyebrow">list</span>
          <h2 id="modalTitle">Настройки</h2>
        </div>
        <button class="icon-btn sm" type="button" data-action="close-modal" aria-label="Закрыть настройки" title="Закрыть">${icon('x')}</button>
      </div>
      <div class="modal-body settings-body">
        ${accountSettingsHtml()}
        <section class="settings-section">
          <div class="settings-title">${icon('sun')}Оформление</div>
          <p class="settings-desc">Выберите тему интерфейса. «Системная» следует настройкам вашего устройства.</p>
          <div class="theme-options" role="group" aria-label="Тема оформления">
            ${themes.map(theme => `<button class="theme-option ${s.theme === theme.value ? 'active' : ''}" type="button" data-action="set-theme" data-theme="${theme.value}" aria-pressed="${s.theme === theme.value ? 'true' : 'false'}">${icon(theme.iconName)}<span>${theme.label}</span></button>`).join('')}
          </div>
        </section>
        <section class="settings-section">
          <div class="settings-title">${icon('timer')}Помодоро</div>
          <p class="settings-desc">Длительность интервалов в минутах. Изменения сохраняются автоматически.</p>
          <div class="duration-grid">
            <label class="duration-field">
              <span class="field-label">Фокус</span>
              <input class="input" id="setPomoWork" type="number" min="1" max="180" step="1" inputmode="numeric" value="${s.pomodoro.work}">
            </label>
            <label class="duration-field">
              <span class="field-label">Короткий перерыв</span>
              <input class="input" id="setPomoShort" type="number" min="1" max="60" step="1" inputmode="numeric" value="${s.pomodoro.short}">
            </label>
            <label class="duration-field">
              <span class="field-label">Длинный перерыв</span>
              <input class="input" id="setPomoLong" type="number" min="1" max="120" step="1" inputmode="numeric" value="${s.pomodoro.long}">
            </label>
          </div>
        </section>
        <section class="settings-section">
          <div class="settings-title">${icon('bell')}Напоминания</div>
          <p class="settings-desc">Уведомления браузера приходят в срок задачи. Пока приложение открыто, также звучит сигнал и появляется сообщение внутри вкладки.</p>
          <div class="notify-row" id="notifyStatusRow">${notifyStatusHtml()}</div>
        </section>
        <section class="settings-section">
          <div class="settings-title">${icon('download')}Данные</div>
          <p class="settings-desc">Задачи и список покупок хранятся локально в этом браузере. «Очистить» удаляет все задачи и товары из «К покупке» и оставляет пустой список, «Сбросить» возвращает демонстрационные данные. Для переноса расписания используйте экспорт и импорт.</p>
          <div class="data-actions">
            <button class="btn btn-outline" type="button" data-action="export-data">${icon('download')}Экспорт</button>
            <button class="btn btn-outline" type="button" data-action="import-data">${icon('upload')}Импорт</button>
            <button class="btn btn-outline btn-danger-ghost" type="button" data-action="clear-data">${icon('trash')}Очистить</button>
            <button class="btn btn-outline btn-danger-ghost" type="button" data-action="reset-demo">${icon('rotate')}Сбросить</button>
          </div>
        </section>
        <section class="settings-section">
          <div class="settings-title">${icon('info')}Горячие клавиши</div>
          <div class="shortcut-list">
            <div class="shortcut-row"><span>Новая задача</span><kbd>N</kbd></div>
            <div class="shortcut-row"><span>Поиск по задачам</span><kbd>Ctrl K</kbd></div>
            <div class="shortcut-row"><span>Таймер Помодоро</span><kbd>P</kbd></div>
            <div class="shortcut-row"><span>Открыть «Сегодня»</span><kbd>T</kbd></div>
            <div class="shortcut-row"><span>Закрыть окно или панель</span><kbd>Esc</kbd></div>
            <div class="shortcut-row"><span>Сохранить задачу</span><kbd>Ctrl Enter</kbd></div>
          </div>
        </section>
        <div class="about-note">
          ${icon('info')}
          <span>list работает офлайн и не отправляет данные в интернет. Напоминания и таймер работают, пока вкладка открыта.</span>
        </div>
      </div>
      <div class="modal-foot">
        <div class="modal-foot-right">
          <button class="btn btn-primary" type="submit">${icon('check')}Готово</button>
        </div>
      </div>
    </form>
  </div>`;
}

/* ==========================================================================
   Подтверждение
   ========================================================================== */
function openConfirm({ title, message, confirmLabel = 'Подтвердить', cancelLabel = 'Отмена', danger = false, iconName = 'alert', onConfirm = null }) {
  ui.modal = { type: 'confirm', title, message, confirmLabel, cancelLabel, danger, iconName, onConfirm };
  renderModal();
}

function confirmModalHtml(modal) {
  return `<div class="modal-backdrop" data-action="modal-backdrop">
    <div class="modal sm" role="alertdialog" aria-modal="true" aria-labelledby="modalTitle" aria-describedby="confirmDesc">
      <div class="modal-body" style="padding-top:22px">
        <div class="confirm-body">
          <div class="confirm-icon ${modal.danger ? 'danger' : ''}">${icon(modal.iconName || 'alert')}</div>
          <div class="confirm-text">
            <h2 id="modalTitle">${esc(modal.title)}</h2>
            <p id="confirmDesc">${esc(modal.message)}</p>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <div class="modal-foot-right">
          <button class="btn btn-ghost" type="button" data-action="close-modal" data-autofocus>${esc(modal.cancelLabel || 'Отмена')}</button>
          <button class="btn ${modal.danger ? 'btn-danger' : 'btn-primary'}" type="button" data-action="confirm-ok">${esc(modal.confirmLabel || 'Подтвердить')}</button>
        </div>
      </div>
    </div>
  </div>`;
}
