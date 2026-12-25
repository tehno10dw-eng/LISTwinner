/* ==========================================================================
   Тик-Так — ядро: константы, даты, состояние, парсер быстрого ввода
   ========================================================================== */
'use strict';

/* Ключи localStorage: данные задач хранятся отдельно для каждого аккаунта */
const LEGACY_STORAGE_KEY = 'tiktak.v1';
const DATA_KEY_PREFIX = 'list.data.';
const ACCOUNTS_KEY = 'list.accounts.v1';
const SESSION_KEY = 'list.session.v1';
const APP_VERSION = 1;

const LIST_COLORS = ['#4c6bf5', '#8b5cf6', '#ec4899', '#f97316', '#f59e0b', '#10b981', '#14b8a6', '#0ea5e9'];

const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const WEEKDAYS_CAL = [
  { short: 'Пн', weekend: false }, { short: 'Вт', weekend: false }, { short: 'Ср', weekend: false },
  { short: 'Чт', weekend: false }, { short: 'Пт', weekend: false }, { short: 'Сб', weekend: true },
  { short: 'Вс', weekend: true }
];
const CAL_WEEK_HOUR_PX = 56;
const CAL_WEEK_DEFAULT_START = 7;
const CAL_WEEK_DEFAULT_END = 23;

const PRIORITY_LABEL = { 0: 'Без приоритета', 1: 'Низкий приоритет', 2: 'Средний приоритет', 3: 'Высокий приоритет' };
const PRIORITY_SHORT = { 0: 'Нет', 1: 'Низкий', 2: 'Средний', 3: 'Высокий' };

const RULES = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'];
const RULE_LABEL = {
  none: 'Не повторять',
  daily: 'Ежедневно',
  weekdays: 'По будням',
  weekly: 'Еженедельно',
  monthly: 'Ежемесячно',
  yearly: 'Ежегодно'
};
const RULE_SHORT = {
  daily: 'каждый день', weekdays: 'по будням', weekly: 'каждую неделю', monthly: 'каждый месяц', yearly: 'каждый год'
};

const REMINDERS = [
  { value: 'none', label: 'Без напоминания', minutes: null },
  { value: 'at', label: 'В момент срока', minutes: 0 },
  { value: '10m', label: 'За 10 минут', minutes: 10 },
  { value: '30m', label: 'За 30 минут', minutes: 30 },
  { value: '1h', label: 'За 1 час', minutes: 60 },
  { value: '1d', label: 'За 1 день', minutes: 1440 }
];

/* ==========================================================================
   Утилиты
   ========================================================================== */
function uid(prefix = 'id') {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function icon(name, extraClass = '') {
  return `<svg class="icon ${extraClass}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function plural(n, forms) {
  const abs = Math.abs(Number(n) || 0) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function pluralTasks(n) {
  return `${n} ${plural(n, ['задача', 'задачи', 'задач'])}`;
}

/* ==========================================================================
   Даты (всё локально, без UTC-сдвигов)
   ========================================================================== */
function toDateStr(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseDate(str) {
  const [y, m, d] = String(str).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

function todayStr() {
  return toDateStr(new Date());
}

function addDays(dateStr, days) {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

function addMonths(dateStr, months) {
  const d = parseDate(dateStr);
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months, 1, 12, 0, 0, 0);
  const daysInMonth = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, daysInMonth));
  return toDateStr(target);
}

function addYears(dateStr, years) {
  const d = parseDate(dateStr);
  const month = d.getMonth();
  const day = d.getDate();
  const target = new Date(d.getFullYear() + years, month, 1, 12, 0, 0, 0);
  const daysInMonth = new Date(target.getFullYear(), month + 1, 0).getDate();
  target.setDate(Math.min(day, daysInMonth));
  return toDateStr(target);
}

function diffDays(a, b) {
  return Math.round((parseDate(a).getTime() - parseDate(b).getTime()) / 86400000);
}

function isDateStr(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d, 12);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function isTimeStr(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function timeToMinutes(value) {
  if (!isTimeStr(value)) return null;
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(total) {
  const clamped = clamp(Math.round(Number(total) || 0), 0, 23 * 60 + 59);
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

function taskTimeLabel(task) {
  if (!task || !task.dueTime) return '';
  if (task.dueEndTime && task.dueEndTime > task.dueTime) return `${task.dueTime}–${task.dueEndTime}`;
  return task.dueTime;
}

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : '';
}

function formatDateShort(dateStr, withWeekday = false) {
  const d = parseDate(dateStr);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const base = `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${sameYear ? '' : ' ' + d.getFullYear()}`;
  if (!withWeekday) return base;
  return `${capitalize(WEEKDAYS_SHORT[d.getDay()])}, ${base}`;
}

/** «Сегодня» / «Завтра» / «Вчера» или дата */
function formatRelativeDay(dateStr) {
  const delta = diffDays(dateStr, todayStr());
  if (delta === 0) return 'Сегодня';
  if (delta === 1) return 'Завтра';
  if (delta === -1) return 'Вчера';
  return formatDateShort(dateStr, true);
}

/** «Вторник, 22 декабря» */
function formatDayLong(dateStr) {
  const d = parseDate(dateStr);
  return `${capitalize(WEEKDAYS_FULL[d.getDay()])}, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
}

/** «22 — 28 декабря» или «29 декабря — 4 января» */
function formatDateRange(startStr, endStr) {
  const a = parseDate(startStr);
  const b = parseDate(endStr);
  if (a.getFullYear() !== b.getFullYear()) {
    return `${a.getDate()} ${MONTHS_GEN[a.getMonth()]} ${a.getFullYear()} — ${b.getDate()} ${MONTHS_GEN[b.getMonth()]} ${b.getFullYear()}`;
  }
  if (a.getMonth() === b.getMonth()) {
    return `${a.getDate()} — ${b.getDate()} ${MONTHS_GEN[b.getMonth()]}`;
  }
  return `${a.getDate()} ${MONTHS_GEN[a.getMonth()]} — ${b.getDate()} ${MONTHS_GEN[b.getMonth()]}`;
}

/** Метка срока для строки задачи */
function getDueInfo(dateStr) {
  if (!dateStr) return null;
  const delta = diffDays(dateStr, todayStr());
  if (delta < 0) {
    return { text: formatDateShort(dateStr), cls: 'is-overdue', title: 'Просрочено' };
  }
  if (delta === 0) return { text: 'Сегодня', cls: 'is-today', title: 'Сегодня' };
  if (delta === 1) return { text: 'Завтра', cls: '', title: 'Завтра' };
  return { text: formatDateShort(dateStr, delta < 7), cls: '', title: '' };
}

function formatCompletedAt(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const dateStr = toDateStr(d);
  const delta = diffDays(dateStr, todayStr());
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (delta === 0) return `Сегодня, ${time}`;
  if (delta === -1) return `Вчера, ${time}`;
  return `${formatDateShort(dateStr)}, ${time}`;
}

function completedDayKey(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return toDateStr(d);
}

/** Следующая дата для повторяющейся задачи (всегда в будущем) */
function nextOccurrence(baseDate, rule) {
  const step = (value) => {
    switch (rule) {
      case 'daily': return addDays(value, 1);
      case 'weekdays': {
        let n = addDays(value, 1);
        let guard = 0;
        while ([0, 6].includes(parseDate(n).getDay()) && guard < 10) {
          n = addDays(n, 1);
          guard++;
        }
        return n;
      }
      case 'weekly': return addDays(value, 7);
      case 'monthly': return addMonths(value, 1);
      case 'yearly': return addYears(value, 1);
      default: return value;
    }
  };
  const today = todayStr();
  let next = step(baseDate || today);
  let guard = 0;
  while (next <= today && guard < 800) {
    next = step(next);
    guard++;
  }
  return next;
}

function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'Доброе утро';
  if (h >= 12 && h < 18) return 'Добрый день';
  if (h >= 18 && h < 23) return 'Добрый вечер';
  return 'Доброй ночи';
}

function reminderInfo(value) {
  return REMINDERS.find(r => r.value === value) || REMINDERS[0];
}

function dueDateTimeMs(task) {
  if (!task.dueDate || !task.dueTime) return null;
  const d = parseDate(task.dueDate);
  const [h, m] = task.dueTime.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

function reminderFireAtMs(task) {
  const info = reminderInfo(task.reminder);
  const due = dueDateTimeMs(task);
  if (info.minutes == null || due == null) return null;
  return due - info.minutes * 60000;
}

/* ==========================================================================
   Состояние
   ========================================================================== */
let state = null;
let currentUser = null;

function dataKeyFor(userId) {
  return DATA_KEY_PREFIX + userId;
}

const ui = {
  current: { type: 'today' },
  searchQuery: '',
  allFilter: 'all',
  calendarMode: 'month',
  calendarMonth: new Date().getMonth(),
  calendarYear: new Date().getFullYear(),
  selectedDate: todayStr(),
  showCompletedToday: false,
  sidebarOpen: false,
  modal: null,
  pomodoroOpen: false,
  dragTaskId: null,
  dragCalTaskId: null,
  quickDraft: '',
  shoppingDraft: '',
  focusAfterRender: null
};

function defaultSettings() {
  return { theme: 'system', pomodoro: { work: 25, short: 5, long: 15 } };
}

function defaultInbox() {
  return { id: 'inbox', name: 'Входящие', color: '#4c6bf5', builtin: true };
}

function createSeedState() {
  const now = new Date();
  const t = todayStr();
  const nowMs = now.getTime();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 5).getTime();
  const elapsed = Math.max(1000, nowMs - dayStart);
  const comp1 = new Date(nowMs - Math.min(42 * 60000, elapsed * 0.28)).toISOString();
  const comp2 = new Date(nowMs - Math.min(110 * 60000, elapsed * 0.6)).toISOString();
  const yesterday = addDays(t, -1);

  const lists = [
    defaultInbox(),
    { id: 'work', name: 'Работа', color: '#8b5cf6', builtin: false },
    { id: 'personal', name: 'Личное', color: '#ec4899', builtin: false },
    { id: 'home', name: 'Дом', color: '#f59e0b', builtin: false },
    { id: 'health', name: 'Здоровье', color: '#10b981', builtin: false }
  ];

  let seq = 0;
  const mk = (data) => {
    seq += 1;
    return {
      id: 't_seed_' + seq,
      title: '',
      notes: '',
      listId: 'inbox',
      dueDate: null,
      dueTime: null,
      dueEndTime: null,
      priority: 0,
      completed: false,
      completedAt: null,
      createdAt: new Date(nowMs - (60 - seq) * 3600000).toISOString(),
      order: seq * 10,
      recurrence: 'none',
      reminder: 'none',
      reminderFired: false,
      subtasks: [],
      pomodoros: 0,
      ...data
    };
  };
  const sub = (title, done = false) => ({ id: uid('s'), title, done });

  const tasks = [
    mk({
      title: 'Созвон с командой по проекту', listId: 'work', dueDate: t, dueTime: '11:00', dueEndTime: '12:00', priority: 3,
      notes: 'Обсудить план на неделю и распределение задач.',
      subtasks: [sub('Подготовить повестку', true), sub('Собрать статусы по задачам'), sub('Отправить итоги встречи')]
    }),
    mk({
      title: 'Ответить на важные письма', listId: 'work', dueDate: t, dueTime: '16:00', priority: 2,
      recurrence: 'weekdays', notes: 'Сначала письма от клиентов и руководителя.'
    }),
    mk({
      title: 'Купить продукты на ужин', listId: 'home', dueDate: t, dueTime: '19:00',
      subtasks: [sub('Овощи и фрукты', true), sub('Молоко и яйца'), sub('Хлеб')]
    }),
    mk({ title: 'Позвонить маме', listId: 'personal', dueDate: t, priority: 2 }),
    mk({ title: 'Выпить 8 стаканов воды', listId: 'health', dueDate: t, priority: 1, recurrence: 'daily' }),
    mk({
      title: 'Оплатить коммунальные услуги', listId: 'home', dueDate: yesterday, priority: 3,
      notes: 'Квитанция в почте — не забудьте про свет и воду.'
    }),
    mk({
      title: 'Подготовить презентацию для клиента', listId: 'work', dueDate: addDays(t, 1), dueTime: '10:00', dueEndTime: '11:30', priority: 3,
      notes: 'Финальная встреча уже скоро — нужны слайды и цифры по бюджету.',
      subtasks: [sub('Собрать материалы', true), sub('Сделать черновик слайдов'), sub('Согласовать с дизайнером')]
    }),
    mk({ title: 'Тренировка в зале', listId: 'health', dueDate: addDays(t, 1), dueTime: '19:30', dueEndTime: '21:00', priority: 1, recurrence: 'weekly' }),
    mk({ title: 'Ужин с друзьями', listId: 'personal', dueDate: addDays(t, 2), dueTime: '19:00', dueEndTime: '21:00', notes: 'Забронировать столик в «Оливе».' }),
    mk({ title: 'Оплатить интернет', listId: 'home', dueDate: addDays(t, 3), priority: 2, recurrence: 'monthly' }),
    mk({
      title: 'Сдать отчёт за квартал', listId: 'work', dueDate: addDays(t, 5), dueTime: '18:00', priority: 3,
      notes: 'Прикрепить таблицу с расходами и краткие выводы.',
      subtasks: [sub('Свести цифры'), sub('Проверить у руководителя')]
    }),
    mk({ title: 'Разобрать шкаф', listId: 'home', dueDate: addDays(t, 5), priority: 1 }),
    mk({ title: 'Плановый осмотр у врача', listId: 'health', dueDate: addDays(t, 7), dueTime: '09:30' }),
    mk({ title: 'Выбрать подарок сестре', listId: 'personal', priority: 2, notes: 'Посмотреть варианты на маркетплейсе.' }),
    mk({ title: 'Придумать идеи для отпуска', listId: 'inbox', priority: 1 }),
    mk({
      title: 'Утренняя планёрка', listId: 'work', dueDate: t, dueTime: '09:00', dueEndTime: '09:30', priority: 2,
      completed: true, completedAt: comp1, notes: 'Коротко сверились по задачам на день.'
    }),
    mk({ title: 'Принять витамины', listId: 'health', dueDate: t, completed: true, completedAt: comp2 }),
    mk({
      title: 'Написать отчёт о встречах', listId: 'work', dueDate: yesterday, priority: 1,
      completed: true, completedAt: new Date(nowMs - 26 * 3600000).toISOString()
    })
  ];

  const shopping = [
    { id: 'sh_seed_1', title: 'Молоко 2,5%', done: false, createdAt: new Date(nowMs - 5 * 3600000).toISOString() },
    { id: 'sh_seed_2', title: 'Хлеб цельнозерновой', done: false, createdAt: new Date(nowMs - 4 * 3600000).toISOString() },
    { id: 'sh_seed_3', title: 'Яйца, 10 шт.', done: false, createdAt: new Date(nowMs - 3 * 3600000).toISOString() },
    { id: 'sh_seed_4', title: 'Яблоки', done: false, createdAt: new Date(nowMs - 2 * 3600000).toISOString() },
    { id: 'sh_seed_5', title: 'Кофе в зёрнах', done: true, createdAt: new Date(nowMs - 8 * 3600000).toISOString() },
    { id: 'sh_seed_6', title: 'Зубная паста', done: true, createdAt: new Date(nowMs - 7 * 3600000).toISOString() }
  ];

  return {
    version: APP_VERSION,
    tasks,
    lists,
    shopping,
    settings: defaultSettings(),
    stats: { focus: {} }
  };
}

// Пустое состояние для нового аккаунта: никаких задач, только список «Входящие»
function createEmptyState() {
  return {
    version: APP_VERSION,
    tasks: [],
    lists: [defaultInbox()],
    shopping: [],
    settings: defaultSettings(),
    stats: { focus: {} }
  };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Файл не похож на резервную копию list');
  }
  if (!Array.isArray(raw.tasks)) {
    throw new Error('В файле нет списка задач');
  }

  // Списки
  const lists = [];
  const usedListIds = new Set();
  if (Array.isArray(raw.lists)) {
    raw.lists.forEach((item, index) => {
      if (!item || typeof item !== 'object') return;
      let id = String(item.id || uid('l'));
      if (usedListIds.has(id)) id = uid('l');
      usedListIds.add(id);
      const name = String(item.name || 'Список').trim().slice(0, 40) || 'Список';
      const color = /^#[0-9a-fA-F]{6}$/.test(String(item.color || '')) ? item.color : LIST_COLORS[(index + 1) % LIST_COLORS.length];
      lists.push({ id, name, color, builtin: id === 'inbox' });
    });
  }
  if (!lists.some(l => l.id === 'inbox')) lists.unshift(defaultInbox());
  lists.forEach(l => { l.builtin = l.id === 'inbox'; });
  // «Входящие» всегда первыми
  lists.sort((a, b) => (b.id === 'inbox') - (a.id === 'inbox'));

  // Задачи
  const usedTaskIds = new Set();
  const tasks = raw.tasks.map((item, index) => {
    const src = item && typeof item === 'object' ? item : {};
    let id = String(src.id || uid('t'));
    if (usedTaskIds.has(id)) id = uid('t');
    usedTaskIds.add(id);

    let listId = String(src.listId || 'inbox');
    if (!lists.some(l => l.id === listId)) listId = 'inbox';

    const completed = !!src.completed;
    let completedAt = null;
    if (completed) {
      const parsed = src.completedAt ? new Date(src.completedAt) : new Date();
      completedAt = isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
    }

    const priority = [0, 1, 2, 3].includes(Number(src.priority)) ? Number(src.priority) : 0;
    const order = Number.isFinite(Number(src.order)) ? Number(src.order) : (index + 1) * 10;
    const recurrence = RULES.includes(src.recurrence) ? src.recurrence : 'none';
    const reminder = REMINDERS.some(r => r.value === src.reminder) ? src.reminder : 'none';
    const dueDate = isDateStr(src.dueDate) ? src.dueDate : null;
    const rawDueTime = isTimeStr(src.dueTime) ? src.dueTime : null;
    const rawDueEndTime = isTimeStr(src.dueEndTime) ? src.dueEndTime : null;
    const dueTime = dueDate ? rawDueTime : null;
    const dueEndTime = dueDate && dueTime && rawDueEndTime && rawDueEndTime > dueTime ? rawDueEndTime : null;

    const subtasks = Array.isArray(src.subtasks)
      ? src.subtasks.map(s => ({
          id: String((s && s.id) || uid('s')),
          title: String((s && s.title) || '').trim().slice(0, 200),
          done: !!(s && s.done)
        })).filter(s => s.title)
      : [];

    return {
      id,
      title: String(src.title || 'Без названия').trim().slice(0, 300) || 'Без названия',
      notes: String(src.notes || '').slice(0, 5000),
      listId,
      dueDate,
      dueTime,
      dueEndTime,
      priority,
      completed,
      completedAt,
      createdAt: (() => {
        const d = src.createdAt ? new Date(src.createdAt) : new Date();
        return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
      })(),
      order,
      recurrence: dueDate ? recurrence : 'none',
      reminder: (dueDate && dueTime) ? reminder : 'none',
      reminderFired: !!src.reminderFired,
      subtasks,
      pomodoros: Math.max(0, Number(src.pomodoros) || 0)
    };
  });

  // Список покупок «К покупке»
  const usedShoppingIds = new Set();
  const shopping = (Array.isArray(raw.shopping) ? raw.shopping : []).map(item => {
    const src = item && typeof item === 'object' ? item : {};
    const title = String(src.title || '').trim().slice(0, 200);
    if (!title) return null;
    let id = String(src.id || uid('sh'));
    if (usedShoppingIds.has(id)) id = uid('sh');
    usedShoppingIds.add(id);
    const created = src.createdAt ? new Date(src.createdAt) : new Date();
    return {
      id,
      title,
      done: !!src.done,
      createdAt: isNaN(created.getTime()) ? new Date().toISOString() : created.toISOString()
    };
  }).filter(Boolean);

  // Настройки
  const baseSettings = defaultSettings();
  const rs = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const theme = ['light', 'dark', 'system'].includes(rs.theme) ? rs.theme : baseSettings.theme;
  const rp = rs.pomodoro && typeof rs.pomodoro === 'object' ? rs.pomodoro : {};
  const settings = {
    theme,
    pomodoro: {
      work: clamp(Math.round(Number(rp.work) || baseSettings.pomodoro.work), 1, 180),
      short: clamp(Math.round(Number(rp.short) || baseSettings.pomodoro.short), 1, 60),
      long: clamp(Math.round(Number(rp.long) || baseSettings.pomodoro.long), 1, 120)
    }
  };

  // Статистика фокуса
  const stats = { focus: {} };
  const rf = raw.stats && raw.stats.focus && typeof raw.stats.focus === 'object' ? raw.stats.focus : {};
  Object.keys(rf).forEach(key => {
    if (!isDateStr(key)) return;
    const entry = rf[key] || {};
    stats.focus[key] = {
      sessions: Math.max(0, Math.round(Number(entry.sessions) || 0)),
      minutes: Math.max(0, Math.round(Number(entry.minutes) || 0))
    };
  });

  return { version: APP_VERSION, tasks, lists, shopping, settings, stats };
}

function loadState(userId = currentUser ? currentUser.id : null) {
  if (!userId) return null;
  let raw;
  try {
    raw = localStorage.getItem(dataKeyFor(userId));
  } catch (err) {
    console.warn('Не удалось прочитать сохранённые данные:', err);
    return null;
  }
  if (!raw) return null;
  try {
    return normalizeState(JSON.parse(raw));
  } catch (err) {
    console.warn('Сохранённые данные повреждены, загружаем демо-режим:', err);
    try { localStorage.setItem(dataKeyFor(userId) + '.broken_' + Date.now(), raw); } catch (e) { /* ignore */ }
    return null;
  }
}

function saveState() {
  if (!currentUser || !state) return false;
  try {
    localStorage.setItem(dataKeyFor(currentUser.id), JSON.stringify(state));
    return true;
  } catch (err) {
    console.warn('Не удалось сохранить данные:', err);
    return false;
  }
}

/* ==========================================================================
   Доступ к данным
   ========================================================================== */
function getList(id) {
  return state.lists.find(l => l.id === id) || state.lists[0];
}

function findTask(id) {
  return state.tasks.find(t => t.id === id) || null;
}

function findListByName(name) {
  const needle = String(name || '').trim().toLowerCase();
  if (!needle) return null;
  return state.lists.find(l => l.name.toLowerCase() === needle) || null;
}

function isOverdueTask(task) {
  return !task.completed && !!task.dueDate && task.dueDate < todayStr();
}

function sortByTimeThenOrder(a, b) {
  const at = a.dueTime || '99:99';
  const bt = b.dueTime || '99:99';
  if (at !== bt) return at < bt ? -1 : 1;
  return (a.order - b.order) || (a.createdAt < b.createdAt ? -1 : 1);
}

function sortByOrder(a, b) {
  return (a.order - b.order) || (a.createdAt < b.createdAt ? -1 : 1);
}

function computeCounts() {
  const t = todayStr();
  const end = addDays(t, 7);
  const counts = {
    today: 0, inbox: 0, upcoming: 0, all: 0, completed: 0, shopping: 0,
    lists: {}, overdue: 0, doneToday: 0, focusMinutes: 0, sessions: 0
  };
  counts.shopping = (Array.isArray(state.shopping) ? state.shopping : []).filter(item => !item.done).length;
  state.tasks.forEach(task => {
    if (task.completed) {
      counts.completed += 1;
      if (task.completedAt && completedDayKey(task.completedAt) === t) counts.doneToday += 1;
      return;
    }
    counts.all += 1;
    counts.lists[task.listId] = (counts.lists[task.listId] || 0) + 1;
    if (task.listId === 'inbox') counts.inbox += 1;
    if (task.dueDate) {
      if (task.dueDate <= t) {
        counts.today += 1;
        if (task.dueDate < t) counts.overdue += 1;
      } else if (task.dueDate <= end) {
        counts.upcoming += 1;
      }
    }
  });
  const focus = state.stats.focus[t] || {};
  counts.focusMinutes = focus.minutes || 0;
  counts.sessions = focus.sessions || 0;
  return counts;
}

function getTodayStats() {
  const counts = computeCounts();
  const done = counts.doneToday;
  const remaining = counts.today;
  const total = done + remaining;
  return {
    remaining,
    overdue: counts.overdue,
    done,
    total,
    pct: total ? Math.round((done / total) * 100) : 0,
    focusMinutes: counts.focusMinutes,
    sessions: counts.sessions
  };
}

/* ==========================================================================
   Поиск с подсветкой
   ========================================================================== */
function highlightText(text, query) {
  const source = String(text || '');
  const q = String(query || '').trim();
  if (!q) return esc(source);
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = source.split(new RegExp(`(${escaped})`, 'giu'));
  return parts.map((part, i) => (i % 2 === 1 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}

/* ==========================================================================
   Быстрое добавление: разбор текста вроде «Завтра в 10:00 созвон #Работа !высокий»
   ========================================================================== */
function parseQuickAdd(raw, defaults = {}) {
  let text = String(raw || '').replace(/\s+/g, ' ').trim();
  const result = {
    title: '',
    listId: defaults.listId || 'inbox',
    dueDate: defaults.dueDate || null,
    dueTime: null,
    dueEndTime: null,
    priority: 0,
    tokens: []
  };
  if (!text) return result;

  const today = todayStr();
  let dateFound = false;
  let timeFound = false;
  let listFound = false;

  const pushDateToken = (label) => {
    const existing = result.tokens.find(tok => tok.type === 'date');
    if (existing) existing.label = label;
    else result.tokens.push({ type: 'date', label });
  };

  // 1. Список: #"Название со пробелами" или #Название
  const quotedList = text.match(/#"([^"]{1,40})"/);
  if (quotedList) {
    const list = findListByName(quotedList[1]);
    if (list) {
      result.listId = list.id;
      listFound = true;
      result.tokens.push({ type: 'list', label: list.name, color: list.color });
      text = text.replace(quotedList[0], ' ');
    }
  }
  text = text.replace(/(^|\s)#([\p{L}\p{N}_-]{1,32})/gu, (full, pre, name) => {
    if (listFound) return full;
    const list = findListByName(name);
    if (!list) return full;
    result.listId = list.id;
    listFound = true;
    result.tokens.push({ type: 'list', label: list.name, color: list.color });
    return pre + ' ';
  });

  // 2. Приоритет: !высокий / !средний / !низкий / !high / !medium / !low / !1 / !2 / !3
  let priorityFound = false;
  text = text.replace(/(^|\s)!(высок\p{L}*|средн\p{L}*|низк\p{L}*|high|medium|low|[123])(?=$|[\s,.;:])/giu, (full, pre, value) => {
    if (priorityFound) return full;
    const v = value.toLowerCase();
    let p = 0;
    if (v === '1' || v === 'high' || v.startsWith('высок')) p = 3;
    else if (v === '2' || v === 'medium' || v.startsWith('средн')) p = 2;
    else if (v === '3' || v === 'low' || v.startsWith('низк')) p = 1;
    if (!p) return full;
    priorityFound = true;
    result.priority = p;
    result.tokens.push({
      type: 'priority',
      label: PRIORITY_LABEL[p],
      short: PRIORITY_SHORT[p],
      cls: p === 3 ? 'prio-high' : p === 2 ? 'prio-medium' : 'prio-low'
    });
    return pre + ' ';
  });

  // 3. Даты
  const applyDate = (dateStr, label) => {
    result.dueDate = dateStr;
    pushDateToken(label);
    dateFound = true;
  };

  // 3.1. Сегодня / завтра / послезавтра
  if (!dateFound) {
    const m = text.match(/(^|[^\p{L}])(?:на\s+)?(послезавтра|завтра|сегодня)(?=$|[^\p{L}])/iu);
    if (m) {
      const word = m[2].toLowerCase();
      const offset = word === 'сегодня' ? 0 : word === 'завтра' ? 1 : 2;
      applyDate(addDays(today, offset), capitalize(word));
      text = text.replace(m[0], m[1] + ' ');
    }
  }

  // 3.2. Через N дней / недель / месяцев
  if (!dateFound) {
    const m = text.match(/(^|[^\p{L}])(?:через\s+)(\d{1,3})?\s*(день|дня|дней|неделю|недели|недель|месяц|месяца|месяцев)(?=$|[^\p{L}])/iu);
    if (m) {
      const n = Math.max(1, Math.min(999, Number(m[2] || 1)));
      const unit = m[3].toLowerCase();
      let target;
      if (unit.startsWith('мес')) target = addMonths(today, n);
      else if (unit.startsWith('недел')) target = addDays(today, n * 7);
      else target = addDays(today, n);
      applyDate(target, formatDateShort(target));
      text = text.replace(m[0], m[1] + ' ');
    }
  }

  // 3.3. День недели: в пятницу, во вторник, в пн
  if (!dateFound) {
    const m = text.match(/(^|[^\p{L}])(?:(?:в|во)\s+)?(понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье|пн|вт|ср|чт|пт|сб|вс)\.?(?=$|[^\p{L}])/iu);
    if (m) {
      const map = {
        'понедельник': 1, 'вторник': 2, 'среду': 3, 'четверг': 4, 'пятницу': 5, 'субботу': 6, 'воскресенье': 0,
        'пн': 1, 'вт': 2, 'ср': 3, 'чт': 4, 'пт': 5, 'сб': 6, 'вс': 0
      };
      const targetDow = map[m[2].toLowerCase()];
      if (targetDow !== undefined) {
        const currentDow = parseDate(today).getDay();
        let delta = (targetDow - currentDow + 7) % 7;
        if (delta === 0) delta = 7;
        const target = addDays(today, delta);
        applyDate(target, formatDateShort(target));
        text = text.replace(m[0], m[1] + ' ');
      }
    }
  }

  // 3.4. Числовая дата: 25.12, 25/12/2027
  if (!dateFound) {
    const m = text.match(/(^|[^\p{L}\d])(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?=$|[^\p{L}\d])/);
    if (m) {
      const day = Number(m[2]);
      const month = Number(m[3]);
      let year = m[4] ? Number(m[4]) : parseDate(today).getFullYear();
      if (year < 100) year += 2000;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        const dt = new Date(year, month - 1, day, 12);
        if (dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day) {
          let candidate = toDateStr(dt);
          if (!m[4] && candidate < today) candidate = addYears(candidate, 1);
          applyDate(candidate, formatDateShort(candidate));
          text = text.replace(m[0], m[1] + ' ');
        }
      }
    }
  }

  // 3.5. День + месяц словом: 15 января, 1 мая 2027
  if (!dateFound) {
    const monthsRe = 'январ[ья]|феврал[ья]|март[а]?|апрел[ья]|ма[йя]|июн[ья]|июл[ья]|август[а]?|сентябр[ья]|октябр[ья]|ноябр[ья]|декабр[ья]';
    const m = text.match(new RegExp(`(^|[^\\p{L}\\d])(\\d{1,2})\\s+(${monthsRe})(?:\\s+(\\d{4}))?(?=$|[^\\p{L}\\d])`, 'iu'));
    if (m) {
      const day = Number(m[2]);
      const word = m[3].toLowerCase();
      let month = -1;
      if (word.startsWith('январ')) month = 0;
      else if (word.startsWith('феврал')) month = 1;
      else if (word.startsWith('март')) month = 2;
      else if (word.startsWith('апрел')) month = 3;
      else if (word === 'май' || word === 'мая') month = 4;
      else if (word.startsWith('июн')) month = 5;
      else if (word.startsWith('июл')) month = 6;
      else if (word.startsWith('август')) month = 7;
      else if (word.startsWith('сентябр')) month = 8;
      else if (word.startsWith('октябр')) month = 9;
      else if (word.startsWith('ноябр')) month = 10;
      else if (word.startsWith('декабр')) month = 11;
      if (month >= 0) {
        let year = m[4] ? Number(m[4]) : parseDate(today).getFullYear();
        if (day >= 1 && day <= 31) {
          const dt = new Date(year, month, day, 12);
          if (dt.getFullYear() === year && dt.getMonth() === month && dt.getDate() === day) {
            let candidate = toDateStr(dt);
            if (!m[4] && candidate < today) {
              candidate = addYears(candidate, 1);
              // 29 февраля в невисокосный год: addYears вернёт 28 февраля — это допустимо
            }
            applyDate(candidate, formatDateShort(candidate));
            text = text.replace(m[0], m[1] + ' ');
          }
        }
      }
    }
  }

  // 4. Время
  const applyPartOfDay = (h, part) => {
    let out = h;
    if (part === 'дня' || part === 'вечера') {
      if (out >= 1 && out < 12) out += 12;
    } else if (part === 'ночи' || part === 'утра') {
      if (out === 12) out = 0;
    }
    return out;
  };
  const setTime = (h, min) => {
    if (h < 0 || h > 23 || min < 0 || min > 59) return false;
    result.dueTime = `${pad2(h)}:${pad2(min)}`;
    timeFound = true;
    result.tokens.push({ type: 'time', label: result.dueTime });
    return true;
  };
  const setTimeRange = (h1, m1, part1, h2, m2, part2) => {
    const startH = applyPartOfDay(h1, part1);
    const endH = applyPartOfDay(h2, part2);
    if (startH < 0 || startH > 23 || m1 < 0 || m1 > 59 || endH < 0 || endH > 23 || m2 < 0 || m2 > 59) return false;
    const start = `${pad2(startH)}:${pad2(m1)}`;
    const end = `${pad2(endH)}:${pad2(m2)}`;
    if (end <= start) return false;
    result.dueTime = start;
    result.dueEndTime = end;
    timeFound = true;
    result.tokens.push({ type: 'time', label: `${start}–${end}` });
    return true;
  };

  // 4.0. Интервал: «с 10:00 до 12:00», «10:00–12:00», «10:00-12:00»
  if (!timeFound) {
    const m = text.match(/(^|[^\p{L}\d])с\s+(\d{1,2})(?::(\d{2}))?\s*(утра|дня|вечера|ночи)?\s+до\s+(\d{1,2})(?::(\d{2}))?\s*(утра|дня|вечера|ночи)?(?=$|[^\p{L}\d:])/iu);
    if (m) {
      const ok = setTimeRange(
        Number(m[2]), m[3] ? Number(m[3]) : 0, (m[4] || '').toLowerCase(),
        Number(m[5]), m[6] ? Number(m[6]) : 0, (m[7] || '').toLowerCase()
      );
      if (ok) text = text.replace(m[0], m[1] + ' ');
    }
  }
  if (!timeFound) {
    const m = text.match(/(^|[^\p{L}\d])(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})(?=$|[^\p{L}\d])/);
    if (m) {
      const ok = setTimeRange(Number(m[2]), Number(m[3]), '', Number(m[4]), Number(m[5]), '');
      if (ok) text = text.replace(m[0], m[1] + ' ');
    }
  }

  // 4.1. «в 14:30», «в 9 утра», «в 8 вечера»
  if (!timeFound) {
    const m = text.match(/(^|[^\p{L}])(?:в|во)\s+(\d{1,2})(?::(\d{2}))?\s*(утра|дня|вечера|ночи)?(?=$|[^\p{L}\d:])/iu);
    if (m) {
      const h = applyPartOfDay(Number(m[2]), (m[4] || '').toLowerCase());
      const min = m[3] ? Number(m[3]) : 0;
      if (setTime(h, min)) text = text.replace(m[0], m[1] + ' ');
    }
  }

  // 4.2. Просто «14:30»
  if (!timeFound) {
    const m = text.match(/(^|[^\p{L}\d])(\d{1,2}):(\d{2})(?=$|[^\p{L}\d])/);
    if (m) {
      if (setTime(Number(m[2]), Number(m[3]))) text = text.replace(m[0], m[1] + ' ');
    }
  }

  // Время без даты — ставим на сегодня
  if (timeFound && !dateFound && !result.dueDate) {
    result.dueDate = today;
    pushDateToken('Сегодня');
    dateFound = true;
  }

  // Чистим заголовок
  text = text.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
  result.title = text;

  // Порядок чипов в предпросмотре
  const order = { date: 0, time: 1, list: 2, priority: 3 };
  result.tokens.sort((a, b) => order[a.type] - order[b.type]);
  return result;
}
