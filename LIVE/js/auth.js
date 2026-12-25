/* ==========================================================================
   list — локальная авторизация: аккаунты, сессии, пароли и экран входа
   ========================================================================== */
'use strict';

/* ==========================================================================
   Константы и состояние экрана входа
   ========================================================================== */
const AUTH_THEME_KEY = 'list.authTheme.v1';
const AUTH_LAST_LOGIN_KEY = 'list.lastLogin.v1';

const LOGIN_MIN = 3;
const LOGIN_MAX = 20;
const PASSWORD_MIN = 6;
const PASSWORD_MAX = 100;
const NAME_MAX = 40;

const PASSWORD_ALGO_PBKDF2 = 'pbkdf2-sha256';
const PASSWORD_ALGO_FALLBACK = 'sha256-iter';
const PBKDF2_ITERATIONS = 150000;
const FALLBACK_ITERATIONS = 10000;

const LOGIN_RE = /^[A-Za-zА-Яа-яЁё0-9][A-Za-zА-Яа-яЁё0-9._-]*$/;

const authUi = {
  mode: 'login',
  hasAccounts: false,
  legacyAvailable: false,
  error: '',
  notice: '',
  invalidField: null,
  focusId: null,
  busy: false,
  draft: {
    login: { login: '', password: '' },
    register: { name: '', login: '', password: '', password2: '', importLegacy: false }
  }
};

let passwordFormBusy = false;

/* ==========================================================================
   Тема на экране входа (когда пользователь ещё не авторизован)
   ========================================================================== */
function authThemePref() {
  try {
    const value = localStorage.getItem(AUTH_THEME_KEY);
    if (value === 'light' || value === 'dark' || value === 'system') return value;
  } catch (err) { /* ignore */ }
  return 'system';
}

function setAuthThemePref(theme) {
  try { localStorage.setItem(AUTH_THEME_KEY, theme); } catch (err) { /* ignore */ }
  updateAuthThemeButton();
}

function rememberAuthTheme(theme) {
  if (theme !== 'light' && theme !== 'dark' && theme !== 'system') return;
  try { localStorage.setItem(AUTH_THEME_KEY, theme); } catch (err) { /* ignore */ }
}

function updateAuthThemeButton() {
  const btn = document.getElementById('authThemeToggle');
  if (!btn) return;
  const resolved = resolvedTheme();
  btn.innerHTML = icon(resolved === 'dark' ? 'sun' : 'moon');
  const label = resolved === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему';
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

/* ==========================================================================
   SHA-256: запасная реализация для браузеров без Web Crypto
   ========================================================================== */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function rotr32(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function sha256Bytes(bytes) {
  const len = bytes.length;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const data = new Uint8Array(paddedLen);
  data.set(bytes);
  data[len] = 0x80;
  const bitLen = len * 8;
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  data[paddedLen - 8] = (hi >>> 24) & 0xff;
  data[paddedLen - 7] = (hi >>> 16) & 0xff;
  data[paddedLen - 6] = (hi >>> 8) & 0xff;
  data[paddedLen - 5] = hi & 0xff;
  data[paddedLen - 4] = (lo >>> 24) & 0xff;
  data[paddedLen - 3] = (lo >>> 16) & 0xff;
  data[paddedLen - 2] = (lo >>> 8) & 0xff;
  data[paddedLen - 1] = lo & 0xff;

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ]);
  const w = new Uint32Array(64);
  const K = SHA256_K;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] = ((data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = rotr32(x, 7) ^ rotr32(x, 18) ^ (x >>> 3);
      const s1 = rotr32(y, 17) ^ rotr32(y, 19) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    out[i * 4] = (H[i] >>> 24) & 0xff;
    out[i * 4 + 1] = (H[i] >>> 16) & 0xff;
    out[i * 4 + 2] = (H[i] >>> 8) & 0xff;
    out[i * 4 + 3] = H[i] & 0xff;
  }
  return out;
}

function utf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return new Uint8Array(out);
}

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

function hexToBytes(hex) {
  const clean = String(hex || '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16) || 0;
  return out;
}

function concatBytes(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function randomBytes(length) {
  const out = new Uint8Array(length);
  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    try {
      window.crypto.getRandomValues(out);
      return out;
    } catch (err) { /* ignore */ }
  }
  for (let i = 0; i < length; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
}

function randomHex(length) {
  return bytesToHex(randomBytes(length));
}

/* ==========================================================================
   Хеширование паролей
   ========================================================================== */
function hasWebCrypto() {
  return !!(window.crypto && window.crypto.subtle
    && typeof window.crypto.subtle.importKey === 'function'
    && typeof window.crypto.subtle.deriveBits === 'function');
}

async function derivePbkdf2(password, saltHex, iterations) {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await window.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function deriveFallback(password, saltHex, iterations) {
  const salt = hexToBytes(saltHex);
  const passwordBytes = utf8Bytes(password);
  let block = sha256Bytes(concatBytes(salt, passwordBytes));
  for (let i = 1; i < iterations; i++) {
    block = sha256Bytes(concatBytes(block, salt));
  }
  return bytesToHex(block);
}

async function derivePasswordHash(password, algo, saltHex, iterations) {
  if (algo === PASSWORD_ALGO_PBKDF2) {
    if (!hasWebCrypto()) throw new Error('WEB_CRYPTO_UNAVAILABLE');
    return derivePbkdf2(password, saltHex, iterations);
  }
  return deriveFallback(password, saltHex, iterations);
}

async function createPasswordRecord(password) {
  const salt = randomHex(16);
  if (hasWebCrypto()) {
    const hash = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS);
    return { algo: PASSWORD_ALGO_PBKDF2, iterations: PBKDF2_ITERATIONS, salt, hash };
  }
  const hash = deriveFallback(password, salt, FALLBACK_ITERATIONS);
  return { algo: PASSWORD_ALGO_FALLBACK, iterations: FALLBACK_ITERATIONS, salt, hash };
}

function safeEqualHex(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

async function verifyPassword(password, record) {
  if (!record || typeof record.salt !== 'string' || typeof record.hash !== 'string') return false;
  try {
    const hash = await derivePasswordHash(password, record.algo, record.salt, Number(record.iterations) || 0);
    return safeEqualHex(hash, record.hash);
  } catch (err) {
    console.warn('Не удалось проверить пароль:', err);
    return false;
  }
}

/* ==========================================================================
   Хранилище аккаунтов и сессий
   ========================================================================== */
function isValidAccount(user) {
  return !!(user
    && typeof user.id === 'string' && user.id
    && typeof user.login === 'string' && user.login
    && user.password && typeof user.password.salt === 'string' && typeof user.password.hash === 'string');
}

function loadAccounts() {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return { version: 1, users: [] };
    const parsed = JSON.parse(raw);
    const users = Array.isArray(parsed && parsed.users) ? parsed.users.filter(isValidAccount) : [];
    return { version: 1, users };
  } catch (err) {
    console.warn('Не удалось прочитать список аккаунтов:', err);
    return { version: 1, users: [] };
  }
}

function saveAccounts(store) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(store));
    return true;
  } catch (err) {
    console.warn('Не удалось сохранить аккаунты:', err);
    return false;
  }
}

function normalizeLogin(login) {
  return String(login == null ? '' : login).trim();
}

function loginKey(login) {
  return normalizeLogin(login).toLowerCase();
}

function normalizeName(name) {
  return String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
}

function findAccountByLogin(store, login) {
  const key = loginKey(login);
  return store.users.find(user => (user.loginKey ? String(user.loginKey) : loginKey(user.login)) === key) || null;
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || typeof session.userId !== 'string' || !session.userId) return null;
    return session;
  } catch (err) {
    return null;
  }
}

function writeSession(userId) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      userId,
      token: randomHex(16),
      createdAt: Date.now()
    }));
    return true;
  } catch (err) {
    console.warn('Не удалось сохранить сессию:', err);
    return false;
  }
}

function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch (err) { /* ignore */ }
}

function getSessionUser() {
  const session = loadSession();
  if (!session) return null;
  const store = loadAccounts();
  const user = store.users.find(item => item.id === session.userId) || null;
  if (!user) {
    clearSession();
    return null;
  }
  return user;
}

function getLastLogin() {
  try { return localStorage.getItem(AUTH_LAST_LOGIN_KEY) || ''; } catch (err) { return ''; }
}

function saveLastLogin(login) {
  try {
    if (login) localStorage.setItem(AUTH_LAST_LOGIN_KEY, login);
    else localStorage.removeItem(AUTH_LAST_LOGIN_KEY);
  } catch (err) { /* ignore */ }
}

/* ==========================================================================
   Данные прошлой версии (tiktak.v1) — переносим только по желанию
   при регистрации; по умолчанию новый аккаунт начинается с пустого списка
   ========================================================================== */
function readLegacyRaw() {
  try { return localStorage.getItem(LEGACY_STORAGE_KEY); } catch (err) { return null; }
}

function legacyTaskCount() {
  const raw = readLegacyRaw();
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.tasks)) return 0;
    return parsed.tasks.length;
  } catch (err) {
    return 0;
  }
}

function hasLegacyData() {
  return legacyTaskCount() > 0;
}

function takeLegacyState() {
  const raw = readLegacyRaw();
  if (!raw) return null;
  try {
    return normalizeState(JSON.parse(raw));
  } catch (err) {
    console.warn('Данные прошлой версии повреждены и не были перенесены:', err);
    try {
      localStorage.setItem(LEGACY_STORAGE_KEY + '.broken_' + Date.now(), raw);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch (e) { /* ignore */ }
    return null;
  }
}

/* ==========================================================================
   Валидация
   ========================================================================== */
function validateLogin(login) {
  const value = normalizeLogin(login);
  if (!value) return 'Введите логин.';
  if (value.length < LOGIN_MIN || value.length > LOGIN_MAX) {
    return `Логин должен содержать от ${LOGIN_MIN} до ${LOGIN_MAX} символов.`;
  }
  if (!LOGIN_RE.test(value)) {
    return 'Логин может содержать буквы, цифры, точку, дефис и подчёркивание и должен начинаться с буквы или цифры.';
  }
  return '';
}

function validatePassword(password, label = 'Пароль') {
  const value = String(password == null ? '' : password);
  if (!value) return `Введите ${label.toLowerCase()}.`;
  if (!value.trim()) return `${label} не может состоять из одних пробелов.`;
  if (value.length < PASSWORD_MIN) return `${label} должен быть не короче ${PASSWORD_MIN} символов.`;
  if (value.length > PASSWORD_MAX) return `${label} слишком длинный (не более ${PASSWORD_MAX} символов).`;
  return '';
}

function validateName(name) {
  if (name.length > NAME_MAX) return `Имя слишком длинное (не более ${NAME_MAX} символов).`;
  return '';
}

function userInitials(name) {
  const parts = normalizeName(name).split(' ').filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

function formatAccountDate(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return '';
  return formatDateShort(toDateStr(date));
}

/* ==========================================================================
   Экран входа и регистрации
   ========================================================================== */
function authModeCopy() {
  if (authUi.mode === 'register') {
    return {
      title: 'Создайте аккаунт',
      sub: 'Один аккаунт — одно расписание. Данные останутся в этом браузере и будут доступны после входа.',
      submit: 'Создать аккаунт',
      submitBusy: 'Создаём аккаунт…'
    };
  }
  return {
    title: 'С возвращением',
    sub: 'Войдите, чтобы открыть свои задачи, календарь и настройки.',
    submit: 'Войти',
    submitBusy: 'Входим…'
  };
}

function authFieldClass(id) {
  return 'input auth-input' + (authUi.invalidField === id ? ' invalid' : '');
}

function authFieldAria(id) {
  return authUi.invalidField === id ? ' aria-invalid="true"' : '';
}

function authLoginFormHtml() {
  const d = authUi.draft.login;
  const copy = authModeCopy();
  return `<form class="auth-form" id="authLoginForm" novalidate autocomplete="on">
    <div class="field">
      <label class="field-label" for="authLogin">${icon('user')}Логин</label>
      <input class="${authFieldClass('authLogin')}" id="authLogin" name="username" type="text" maxlength="${LOGIN_MAX}" placeholder="Например, denis" value="${esc(d.login)}" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false"${authFieldAria('authLogin')}>
    </div>
    <div class="field">
      <label class="field-label" for="authPassword">${icon('lock')}Пароль</label>
      <div class="auth-pass-wrap">
        <input class="${authFieldClass('authPassword')}" id="authPassword" name="password" type="password" maxlength="${PASSWORD_MAX}" placeholder="Ваш пароль" value="${esc(d.password)}" autocomplete="current-password"${authFieldAria('authPassword')}>
        <button class="auth-eye" type="button" data-action="toggle-secret" data-target="authPassword" aria-label="Показать пароль" title="Показать пароль">${icon('eye')}</button>
      </div>
    </div>
    <button class="btn btn-primary btn-block auth-submit" type="submit" ${authUi.busy ? 'disabled' : ''}>${authUi.busy ? esc(copy.submitBusy) : `${icon('arrow-right')}${esc(copy.submit)}`}</button>
  </form>`;
}

function authRegisterFormHtml() {
  const d = authUi.draft.register;
  const copy = authModeCopy();
  return `<form class="auth-form" id="authRegisterForm" novalidate autocomplete="on">
    <div class="field">
      <label class="field-label" for="authRegName">${icon('user')}Имя<span class="optional">— необязательно</span></label>
      <input class="${authFieldClass('authRegName')}" id="authRegName" name="name" type="text" maxlength="${NAME_MAX}" placeholder="Как к вам обращаться" value="${esc(d.name)}" autocomplete="name"${authFieldAria('authRegName')}>
    </div>
    <div class="field">
      <label class="field-label" for="authRegLogin">${icon('user')}Логин</label>
      <input class="${authFieldClass('authRegLogin')}" id="authRegLogin" name="username" type="text" maxlength="${LOGIN_MAX}" placeholder="Например, denis" value="${esc(d.login)}" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false"${authFieldAria('authRegLogin')}>
      <div class="auth-hint">${icon('info')}<span>От ${LOGIN_MIN} до ${LOGIN_MAX} символов: буквы, цифры, «.», «-», «_».</span></div>
    </div>
    <div class="field">
      <label class="field-label" for="authRegPass">${icon('lock')}Пароль</label>
      <div class="auth-pass-wrap">
        <input class="${authFieldClass('authRegPass')}" id="authRegPass" name="new-password" type="password" maxlength="${PASSWORD_MAX}" placeholder="Не короче ${PASSWORD_MIN} символов" value="${esc(d.password)}" autocomplete="new-password"${authFieldAria('authRegPass')}>
        <button class="auth-eye" type="button" data-action="toggle-secret" data-target="authRegPass" aria-label="Показать пароль" title="Показать пароль">${icon('eye')}</button>
      </div>
    </div>
    <div class="field">
      <label class="field-label" for="authRegPass2">${icon('lock')}Повтор пароля</label>
      <div class="auth-pass-wrap">
        <input class="${authFieldClass('authRegPass2')}" id="authRegPass2" name="confirm-password" type="password" maxlength="${PASSWORD_MAX}" placeholder="Повторите пароль" value="${esc(d.password2)}" autocomplete="new-password"${authFieldAria('authRegPass2')}>
        <button class="auth-eye" type="button" data-action="toggle-secret" data-target="authRegPass2" aria-label="Показать пароль" title="Показать пароль">${icon('eye')}</button>
      </div>
    </div>
    ${authUi.legacyAvailable ? `<label class="auth-check" for="authRegLegacy">
      <input class="auth-check-input" type="checkbox" id="authRegLegacy" name="import-legacy" ${d.importLegacy ? 'checked' : ''}>
      <span class="auth-check-text">${icon('sparkles')}<span>Перенести ${pluralTasks(legacyTaskCount())} из прошлой версии list в новый аккаунт</span></span>
    </label>` : ''}
    <button class="btn btn-primary btn-block auth-submit" type="submit" ${authUi.busy ? 'disabled' : ''}>${authUi.busy ? esc(copy.submitBusy) : `${icon('check')}${esc(copy.submit)}`}</button>
  </form>`;
}

function authAutoFocusId() {
  if (authUi.mode === 'login') {
    const d = authUi.draft.login;
    return d.login ? 'authPassword' : 'authLogin';
  }
  const d = authUi.draft.register;
  if (!d.name) return 'authRegName';
  if (!d.login) return 'authRegLogin';
  if (!d.password) return 'authRegPass';
  if (!d.password2) return 'authRegPass2';
  return 'authRegName';
}

function renderAuthScreen() {
  if (!els.authRoot) return;
  const mode = authUi.mode;
  const copy = authModeCopy();
  const resolved = resolvedTheme();
  const themeLabel = resolved === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему';

  let notices = '';
  if (authUi.notice) {
    notices += `<div class="auth-notice">${icon('info')}<span>${esc(authUi.notice)}</span></div>`;
  }
  if (mode === 'login' && !authUi.hasAccounts && !authUi.notice) {
    notices += `<div class="auth-notice">${icon('info')}<span>В этом браузере пока нет аккаунтов. Откройте вкладку «Регистрация», чтобы создать первый.</span></div>`;
  }
  if (mode === 'register' && authUi.legacyAvailable) {
    notices += `<div class="auth-notice">${icon('sparkles')}<span>Найдены ${pluralTasks(legacyTaskCount())} из прошлой версии list. Новый аккаунт начнётся с пустого списка — перенести старые задачи можно галочкой ниже.</span></div>`;
  }

  const errorHtml = authUi.error
    ? `<div class="auth-error" id="authError" role="alert">${icon('alert')}<span>${esc(authUi.error)}</span></div>`
    : '<div class="auth-error" id="authError" role="alert" hidden></div>';

  els.authRoot.innerHTML = `<div class="auth-screen">
    <button class="icon-btn auth-theme" id="authThemeToggle" type="button" data-action="toggle-theme" aria-label="${themeLabel}" title="${themeLabel}">${icon(resolved === 'dark' ? 'sun' : 'moon')}</button>
    <div class="auth-shell">
      <section class="auth-hero" aria-label="О приложении list">
        <div class="auth-brand">
          <div class="brand-mark">${icon('check')}</div>
          <div class="brand-text">
            <span class="brand-name">list</span>
            <span class="brand-sub">планировщик дел</span>
          </div>
        </div>
        <div class="auth-hero-body">
          <h2 class="auth-hero-title">Все дела —<br>в одном месте.</h2>
          <p class="auth-hero-text">Списки, календарь, напоминания и таймер Помодоро. Войдите в аккаунт, чтобы вернуться к своему расписанию.</p>
          <ul class="auth-features">
            <li>${icon('check-circle')}<span>Задачи на сегодня, ближайшие 7 дней и календарь</span></li>
            <li>${icon('repeat')}<span>Повторяющиеся дела и напоминания</span></li>
            <li>${icon('timer')}<span>Таймер Помодоро для концентрации</span></li>
          </ul>
        </div>
        <p class="auth-hero-foot">${icon('lock')}<span>Аккаунт создаётся прямо здесь, без почты и интернета. Данные не покидают этот браузер.</span></p>
      </section>
      <section class="auth-panel">
        <div class="auth-tabs" role="tablist" aria-label="Вход или регистрация">
          <button class="auth-tab ${mode === 'login' ? 'active' : ''}" id="authTabLogin" type="button" role="tab" aria-selected="${mode === 'login' ? 'true' : 'false'}" data-action="auth-tab" data-mode="login">Вход</button>
          <button class="auth-tab ${mode === 'register' ? 'active' : ''}" id="authTabRegister" type="button" role="tab" aria-selected="${mode === 'register' ? 'true' : 'false'}" data-action="auth-tab" data-mode="register">Регистрация</button>
        </div>
        <div class="auth-panel-head">
          <h1>${esc(copy.title)}</h1>
          <p>${esc(copy.sub)}</p>
        </div>
        ${notices}
        ${errorHtml}
        ${mode === 'login' ? authLoginFormHtml() : authRegisterFormHtml()}
        <p class="auth-legal">${icon('info')}<span>Аккаунт и задачи хранятся только в этом браузере. Пароль восстановить нельзя — запомните его или смените в настройках.</span></p>
      </section>
    </div>
  </div>`;

  const focusId = authUi.focusId || (authUi.busy ? null : authAutoFocusId());
  authUi.focusId = null;
  const target = focusId ? document.getElementById(focusId) : null;
  if (target && typeof target.focus === 'function') {
    target.focus({ preventScroll: true });
    if (target.type !== 'password' && typeof target.setSelectionRange === 'function') {
      const len = target.value.length;
      try { target.setSelectionRange(len, len); } catch (err) { /* ignore */ }
    }
  }
}

function showAuthScreen() {
  state = null;
  currentUser = null;
  els.app.hidden = true;
  els.authRoot.hidden = false;
  document.body.classList.add('auth-mode');

  const store = loadAccounts();
  authUi.hasAccounts = store.users.length > 0;
  authUi.legacyAvailable = hasLegacyData();
  authUi.busy = false;
  authUi.error = '';
  authUi.invalidField = null;
  authUi.focusId = null;
  authUi.draft.login.password = '';
  authUi.draft.register.password = '';
  authUi.draft.register.password2 = '';
  authUi.draft.register.importLegacy = false;
  applyTheme();
  renderAuthScreen();
}

function switchAuthMode(mode) {
  if (mode !== 'login' && mode !== 'register') return;
  if (authUi.busy) return;
  if (authUi.mode === mode && !authUi.error && !authUi.notice) {
    renderAuthScreen();
    return;
  }
  authUi.mode = mode;
  authUi.error = '';
  authUi.notice = '';
  authUi.invalidField = null;
  authUi.focusId = null;
  authUi.draft.login.password = '';
  authUi.draft.register.password = '';
  authUi.draft.register.password2 = '';
  authUi.legacyAvailable = hasLegacyData();
  if (!authUi.legacyAvailable) authUi.draft.register.importLegacy = false;
  renderAuthScreen();
}

function handleAuthInput(el) {
  if (el.id === 'authRegLegacy') {
    authUi.draft.register.importLegacy = !!el.checked;
    return;
  }
  const map = {
    authLogin: ['login', 'login'],
    authPassword: ['login', 'password'],
    authRegName: ['register', 'name'],
    authRegLogin: ['register', 'login'],
    authRegPass: ['register', 'password'],
    authRegPass2: ['register', 'password2']
  };
  const target = map[el.id];
  if (!target) return;
  authUi.draft[target[0]][target[1]] = el.value;

  if (authUi.invalidField === el.id) {
    authUi.invalidField = null;
    el.classList.remove('invalid');
    el.removeAttribute('aria-invalid');
  }
  if (authUi.error) {
    authUi.error = '';
    const err = document.getElementById('authError');
    if (err) {
      err.hidden = true;
      const span = err.querySelector('span');
      if (span) span.textContent = '';
    }
  }
}

function setAuthBusy(busy) {
  authUi.busy = busy;
  renderAuthScreen();
}

function authFail(message, fieldId = null) {
  authUi.busy = false;
  authUi.error = message;
  authUi.invalidField = fieldId;
  authUi.focusId = fieldId;
  renderAuthScreen();
}

async function handleLoginSubmit() {
  if (authUi.busy) return;
  const draft = authUi.draft.login;
  const login = normalizeLogin(draft.login);
  const password = draft.password;

  if (!login) { authFail('Введите логин.', 'authLogin'); return; }
  if (!password) { authFail('Введите пароль.', 'authPassword'); return; }

  authUi.notice = '';
  authUi.error = '';
  setAuthBusy(true);
  try {
    const store = loadAccounts();
    const user = findAccountByLogin(store, login);
    let ok = false;
    if (user) ok = await verifyPassword(password, user.password);
    if (!ok) {
      draft.password = '';
      authFail('Неверный логин или пароль. Проверьте раскладку клавиатуры и попробуйте снова.', 'authPassword');
      return;
    }
    draft.password = '';
    authUi.error = '';
    authUi.notice = '';
    authUi.invalidField = null;
    authUi.busy = false;
    saveLastLogin(user.login);
    writeSession(user.id);
    enterApp(user);
  } catch (err) {
    console.warn('Не удалось выполнить вход:', err);
    authFail('Не удалось выполнить вход. Попробуйте ещё раз.');
  }
}

async function handleRegisterSubmit() {
  if (authUi.busy) return;
  const draft = authUi.draft.register;
  const name = normalizeName(draft.name);
  const login = normalizeLogin(draft.login);
  const password = draft.password;
  const password2 = draft.password2;

  const nameError = validateName(name);
  if (nameError) { authFail(nameError, 'authRegName'); return; }
  const loginError = validateLogin(login);
  if (loginError) { authFail(loginError, 'authRegLogin'); return; }
  const passwordError = validatePassword(password);
  if (passwordError) { authFail(passwordError, 'authRegPass'); return; }
  if (password2 !== password) { authFail('Пароли не совпадают. Проверьте повтор.', 'authRegPass2'); return; }

  const store = loadAccounts();
  if (findAccountByLogin(store, login)) {
    authFail('Аккаунт с таким логином уже существует. Войдите или выберите другой логин.', 'authRegLogin');
    return;
  }

  authUi.notice = '';
  authUi.error = '';
  setAuthBusy(true);
  try {
    const passwordRecord = await createPasswordRecord(password);
    const user = {
      id: uid('user'),
      login,
      loginKey: loginKey(login),
      name: name || login,
      password: passwordRecord,
      createdAt: Date.now(),
      passwordChangedAt: null
    };

    // Новый аккаунт всегда начинается с пустого списка. Задачи прошлой версии
    // переносятся, только если пользователь сам поставил галочку при регистрации.
    const legacy = draft.importLegacy ? takeLegacyState() : null;
    const initial = legacy || createEmptyState();
    const dataKey = dataKeyFor(user.id);
    try {
      localStorage.setItem(dataKey, JSON.stringify(initial));
    } catch (err) {
      console.warn('Не удалось сохранить данные аккаунта:', err);
      authFail('Не удалось сохранить данные. Возможно, в браузере закончилось место.');
      return;
    }

    store.users.push(user);
    if (!saveAccounts(store)) {
      try { localStorage.removeItem(dataKey); } catch (e) { /* ignore */ }
      authFail('Не удалось сохранить аккаунт. Проверьте, что браузер разрешает хранение данных.');
      return;
    }
    if (legacy) {
      try { localStorage.removeItem(LEGACY_STORAGE_KEY); } catch (e) { /* ignore */ }
    }

    authUi.draft.register = { name: '', login: '', password: '', password2: '', importLegacy: false };
    authUi.error = '';
    authUi.notice = '';
    authUi.invalidField = null;
    authUi.busy = false;
    authUi.hasAccounts = true;
    saveLastLogin(user.login);
    writeSession(user.id);
    enterApp(user, { welcome: true, migratedLegacy: !!legacy });
  } catch (err) {
    console.warn('Не удалось создать аккаунт:', err);
    authFail('Не удалось создать аккаунт. Попробуйте ещё раз.');
  }
}

/* ==========================================================================
   Вход в приложение, выход и синхронизация между вкладками
   ========================================================================== */
function enterApp(user, options = {}) {
  if (!user) return;
  currentUser = user;
  resetUiAfterDataChange();
  state = loadState(user.id);
  if (!state) state = createEmptyState();
  saveState();
  resetPomodoroRuntime();
  syncCalendarToDate(todayStr());

  els.authRoot.hidden = true;
  els.authRoot.innerHTML = '';
  els.app.hidden = false;
  document.body.classList.remove('auth-mode');

  applyTheme();
  renderAll();
  els.main.scrollTop = 0;

  if (options.welcome) {
    showToast(options.migratedLegacy
      ? 'Данные из прошлой версии перенесены в аккаунт'
      : 'Аккаунт создан. Добро пожаловать!', { type: 'success' });
  }
  setTimeout(checkReminders, 800);
}

function requestLogout() {
  if (!currentUser) return;
  const login = currentUser.login;
  openConfirm({
    title: 'Выйти из аккаунта?',
    message: `Задачи и настройки аккаунта @${login} останутся сохранёнными в этом браузере.`,
    confirmLabel: 'Выйти',
    iconName: 'logout',
    onConfirm: performLogout
  });
}

function performLogout() {
  if (!currentUser) return;
  if (state) saveState();
  const lastLogin = currentUser.login;
  const theme = state && state.settings ? state.settings.theme : 'system';
  rememberAuthTheme(theme);
  saveLastLogin(lastLogin);
  clearSession();

  resetUiAfterDataChange();
  state = null;
  currentUser = null;

  authUi.mode = 'login';
  authUi.busy = false;
  authUi.error = '';
  authUi.invalidField = null;
  authUi.focusId = null;
  authUi.notice = 'Вы вышли из аккаунта. Войдите снова, чтобы продолжить.';
  authUi.draft.login = { login: lastLogin || '', password: '' };
  authUi.draft.register = { name: '', login: '', password: '', password2: '', importLegacy: false };
  showAuthScreen();
}

function handleAuthStorageSync(e) {
  if (!e) return;
  if (e.key !== null && e.key !== SESSION_KEY && e.key !== ACCOUNTS_KEY) return;
  const user = getSessionUser();
  const targetId = user ? user.id : null;
  const activeId = currentUser ? currentUser.id : null;
  if (targetId === activeId) return;

  if (user) {
    enterApp(user);
  } else if (currentUser) {
    resetUiAfterDataChange();
    state = null;
    currentUser = null;
    authUi.mode = 'login';
    authUi.busy = false;
    authUi.error = '';
    authUi.invalidField = null;
    authUi.focusId = null;
    authUi.notice = '';
    authUi.draft.login = { login: authUi.draft.login.login || '', password: '' };
    authUi.draft.register = { name: '', login: '', password: '', password2: '', importLegacy: false };
    showAuthScreen();
  }
}

/* ==========================================================================
   Показ пароля и смена пароля
   ========================================================================== */
function toggleSecret(btn) {
  if (!btn || !btn.dataset || !btn.dataset.target) return;
  const input = document.getElementById(btn.dataset.target);
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.innerHTML = icon(show ? 'eye-off' : 'eye');
  const label = show ? 'Скрыть пароль' : 'Показать пароль';
  btn.setAttribute('aria-label', label);
  btn.title = label;
  try {
    const pos = input.value.length;
    input.focus({ preventScroll: true });
    if (typeof input.setSelectionRange === 'function') input.setSelectionRange(pos, pos);
  } catch (err) { /* ignore */ }
}

function openPasswordModal() {
  if (!currentUser) return;
  passwordFormBusy = false;
  ui.modal = { type: 'password' };
  renderModal();
}

function passwordModalHtml() {
  return `<div class="modal-backdrop" data-action="modal-backdrop">
    <form class="modal sm" id="passwordForm" role="dialog" aria-modal="true" aria-labelledby="modalTitle" novalidate autocomplete="off">
      <div class="modal-head">
        <div>
          <span class="eyebrow">Аккаунт</span>
          <h2 id="modalTitle">Смена пароля</h2>
        </div>
        <button class="icon-btn sm" type="button" data-action="close-modal" aria-label="Закрыть окно" title="Закрыть">${icon('x')}</button>
      </div>
      <div class="modal-body">
        <p class="password-lead">${icon('shield')}<span>Введите текущий пароль и придумайте новый — не короче ${PASSWORD_MIN} символов. Логин: <strong>@${esc(currentUser ? currentUser.login : '')}</strong></span></p>
        <div class="field">
          <label class="field-label" for="pwdCurrent">${icon('lock')}Текущий пароль</label>
          <div class="secret-wrap">
            <input class="input" id="pwdCurrent" type="password" maxlength="${PASSWORD_MAX}" placeholder="Текущий пароль" autocomplete="current-password" data-autofocus aria-describedby="passwordError">
            <button class="secret-toggle" type="button" data-action="toggle-secret" data-target="pwdCurrent" aria-label="Показать пароль" title="Показать пароль">${icon('eye')}</button>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="pwdNew">${icon('lock')}Новый пароль</label>
          <div class="secret-wrap">
            <input class="input" id="pwdNew" type="password" maxlength="${PASSWORD_MAX}" placeholder="Не короче ${PASSWORD_MIN} символов" autocomplete="new-password" aria-describedby="passwordError">
            <button class="secret-toggle" type="button" data-action="toggle-secret" data-target="pwdNew" aria-label="Показать пароль" title="Показать пароль">${icon('eye')}</button>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="pwdNew2">${icon('lock')}Повтор нового пароля</label>
          <div class="secret-wrap">
            <input class="input" id="pwdNew2" type="password" maxlength="${PASSWORD_MAX}" placeholder="Повторите новый пароль" autocomplete="new-password" aria-describedby="passwordError">
            <button class="secret-toggle" type="button" data-action="toggle-secret" data-target="pwdNew2" aria-label="Показать пароль" title="Показать пароль">${icon('eye')}</button>
          </div>
        </div>
        <div class="field-error password-error" id="passwordError" role="alert"></div>
      </div>
      <div class="modal-foot">
        <div class="modal-foot-right">
          <button class="btn btn-ghost" type="button" data-action="close-modal">Отмена</button>
          <button class="btn btn-primary" id="passwordSubmit" type="submit">${icon('check')}Сохранить пароль</button>
        </div>
      </div>
    </form>
  </div>`;
}

function setPasswordError(message, fieldId = null) {
  const err = document.getElementById('passwordError');
  if (err) err.textContent = message || '';
  ['pwdCurrent', 'pwdNew', 'pwdNew2'].forEach(id => {
    const input = document.getElementById(id);
    if (!input) return;
    const bad = !!fieldId && id === fieldId;
    input.classList.toggle('invalid', bad);
    if (bad) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  });
  if (fieldId) {
    const input = document.getElementById(fieldId);
    if (input) input.focus();
  }
}

function clearPasswordErrorOnInput(input) {
  if (!input) return;
  const err = document.getElementById('passwordError');
  if (!err || !err.textContent) return;
  err.textContent = '';
  input.classList.remove('invalid');
  input.removeAttribute('aria-invalid');
}

function setPasswordFormBusy(busy) {
  passwordFormBusy = busy;
  const btn = document.getElementById('passwordSubmit');
  if (!btn) return;
  btn.disabled = busy;
  btn.innerHTML = busy ? `${icon('lock')}Сохраняем…` : `${icon('check')}Сохранить пароль`;
}

async function savePasswordFromForm() {
  if (passwordFormBusy || !currentUser) return;
  const curEl = document.getElementById('pwdCurrent');
  const newEl = document.getElementById('pwdNew');
  const new2El = document.getElementById('pwdNew2');
  if (!curEl || !newEl || !new2El) return;

  const currentValue = curEl.value;
  const newValue = newEl.value;
  const newValue2 = new2El.value;

  if (!currentValue) { setPasswordError('Введите текущий пароль.', 'pwdCurrent'); return; }
  const passError = validatePassword(newValue, 'Новый пароль');
  if (passError) { setPasswordError(passError, 'pwdNew'); return; }
  if (newValue === currentValue) {
    setPasswordError('Новый пароль должен отличаться от текущего.', 'pwdNew');
    return;
  }
  if (newValue2 !== newValue) {
    setPasswordError('Пароли не совпадают. Проверьте повтор.', 'pwdNew2');
    return;
  }

  const store = loadAccounts();
  const account = store.users.find(item => item.id === currentUser.id);
  if (!account) {
    setPasswordError('Аккаунт не найден. Выйдите и войдите снова.');
    return;
  }

  setPasswordError('');
  setPasswordFormBusy(true);
  try {
    const ok = await verifyPassword(currentValue, account.password);
    if (!ok) {
      setPasswordFormBusy(false);
      setPasswordError('Текущий пароль указан неверно.', 'pwdCurrent');
      return;
    }
    const record = await createPasswordRecord(newValue);
    account.password = record;
    account.passwordChangedAt = Date.now();
    if (!saveAccounts(store)) {
      setPasswordFormBusy(false);
      setPasswordError('Не удалось сохранить новый пароль. Попробуйте ещё раз.');
      return;
    }
    currentUser.password = record;
    currentUser.passwordChangedAt = account.passwordChangedAt;
    setPasswordFormBusy(false);
    closeModal();
    showToast('Пароль изменён', { type: 'success' });
  } catch (err) {
    console.warn('Не удалось изменить пароль:', err);
    setPasswordFormBusy(false);
    setPasswordError('Не удалось изменить пароль. Попробуйте ещё раз.');
  }
}
