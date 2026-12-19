const API_BASE = "https://lerning-hub-api.onrender.com";
const TOKEN_KEY = "learning-hub-token-v1";
const EMAIL_KEY = "learning-hub-email-v1";
const BASE_KEY_PREFIX = "learning-hub-base-v1:";
const PROGRESS_STORAGE_KEY = "learning-hub-progress-v1";
let token = localStorage.getItem(TOKEN_KEY) || "";
let currentEmail = localStorage.getItem(EMAIL_KEY) || "";
let dirty = false, syncing = false;
const originalSetItem = Storage.prototype.setItem;

const authMessage = (message, error = false) => {
  const el = document.getElementById("authMsg");
  if (el) { el.textContent = message; el.style.color = error ? "#ff9b9b" : "var(--muted)"; }
};
const setState = text => { const el = document.getElementById("syncState"); if (el) el.textContent = text; };
const authUI = (email = "") => {
  const signed = !!token;
  if (email) { currentEmail = email; originalSetItem.call(localStorage, EMAIL_KEY, email); }
  ["authEmail", "authPassword", "registerBtn", "loginBtn"].forEach(id => {
    const el = document.getElementById(id); if (el) el.hidden = signed;
  });
  const logout = document.getElementById("logoutBtn"); if (logout) logout.hidden = !signed;
  const sync = document.getElementById("syncNowBtn"); if (sync) sync.hidden = !signed;
  setState(signed ? (currentEmail || "Signed in") + " · Cloud sync enabled" : "Not signed in · Cloud sync off");
};
function dropSession() {
  token = "";
  localStorage.removeItem(TOKEN_KEY);
  dirty = false;
  authUI();
}

async function api(path, method = "GET", body) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  // The free server sleeps when idle; tell the user why it is slow instead of looking frozen.
  const slow = setTimeout(() => setState("Waking up the server… this can take up to a minute"), 6000);
  try {
    // Cache-busting query instead of cache:"no-store" - that option adds Cache-Control/Pragma request
    // headers which the server's CORS rules reject, which would block every request.
    const url = API_BASE + path + (method === "GET" ? (path.includes("?") ? "&" : "?") + "_=" + Date.now() : "");
    const response = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 && token) {
      dropSession();
      throw new Error("Session expired. Please log in again.");
    }
    if (!response.ok) throw new Error(data.detail || "Request failed (" + response.status + ")");
    return data;
  } finally { clearTimeout(slow); }
}

// ---- merge logic -------------------------------------------------------------
// Three-way merge: "base" is what the cloud held at the last sync. Whatever changed on this
// device since then wins; everything else follows the cloud. This lets you UNCHECK a topic on
// one device and have it stay unchecked on the other (a plain union could never do that).
const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const sameProgress = (a, b) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const x = a[k], y = b[k];
    const xe = x === undefined || x === null || x === false, ye = y === undefined || y === null || y === false;
    if (xe && ye) continue;
    if (!sameValue(x, y)) return false;
  }
  return true;
};
function mergeProgress(base, local, remote) {
  const merged = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    const v = sameValue(local[key], base[key]) ? remote[key] : local[key];
    if (v !== undefined && v !== null && v !== false) merged[key] = v;
  }
  return merged;
}
const baseKey = () => BASE_KEY_PREFIX + (currentEmail || "");
const readJSON = (key) => { try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { return {}; } };
const readLocal = () => readJSON(PROGRESS_STORAGE_KEY);
const readBase = () => readJSON(baseKey());
const writeBase = data => originalSetItem.call(localStorage, baseKey(), JSON.stringify(data));

// Puts data into the page (its in-memory copy) and localStorage without flagging "unsynced".
function applyProgress(data) {
  originalSetItem.call(localStorage, PROGRESS_STORAGE_KEY, JSON.stringify(data));
  try { saved = data; } catch (e) {}
  if (typeof render === "function") render();
}

// Login: download progress from the database (no upload).
async function pullFromCloud() {
  setState("Loading your data from cloud…");
  const cloud = await api("/api/progress");
  const remote = cloud.progress || {};
  const merged = mergeProgress(readBase(), readLocal(), remote);
  applyProgress(merged);
  writeBase(remote);
  dirty = !sameProgress(merged, remote);
  setState(dirty ? "Unsynced changes · click Save & Sync" : "Loaded from cloud");
}

// Button: merge with the cloud, then save.
async function syncProgress() {
  if (!token) { authMessage("Please log in first to save & sync.", true); return; }
  if (syncing) return;
  syncing = true;
  const btn = document.getElementById("syncNowBtn");
  try {
    if (btn) btn.disabled = true;
    setState("Syncing…");
    const cloud = await api("/api/progress");
    const remote = cloud.progress || {};
    const merged = mergeProgress(readBase(), readLocal(), remote);
    applyProgress(merged);
    await api("/api/progress", "PUT", { progress: merged });
    writeBase(merged);
    dirty = false;
    setState("Saved & synced");
    authMessage("");
  } catch (error) {
    setState(token ? "Sync failed" : "Not signed in · Cloud sync off");
    authMessage(error.message.startsWith("Session") ? error.message : "Cloud sync failed: " + error.message, true);
  } finally {
    syncing = false;
    if (btn) btn.disabled = false;
  }
}

// Changes are only marked "not yet synced" - nothing is sent until the button is clicked.
function markDirty() {
  if (!token) return;
  dirty = true;
  setState("Unsynced changes · click Save & Sync");
}

async function signIn(mode) {
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  if (!email || password.length < 8) return authMessage("Enter a valid email and a password with at least 8 characters.", true);
  authMessage("Connecting…");
  let result;
  try {
    result = await api("/api/auth/" + mode, "POST", { email, password });
  } catch (error) { dropSession(); return authMessage(error.message, true); }
  token = result.access_token; localStorage.setItem(TOKEN_KEY, token);
  authUI(result.email);
  try {
    await pullFromCloud();
    authMessage(mode === "register" ? "Account created. Click Save & Sync to upload your progress." : "Logged in. Your data was loaded from the cloud.");
  } catch (error) {
    // Login itself worked; only the download failed. Stay logged in so the button can retry.
    if (token) { setState(currentEmail + " · Cloud sync enabled"); authMessage("Logged in, but loading cloud data failed: " + error.message + ". Click Save & Sync to retry.", true); }
    else authMessage(error.message, true);
  }
}

async function restoreCloudSession() {
  if (!token) return authUI();
  authUI();
  try {
    const me = await api("/api/auth/me");
    authUI(me.email);
    await pullFromCloud();
  } catch (error) {
    if (!token) authMessage("Session expired. Please log in again.", true);   // 401: api() already logged us out
    else { setState((currentEmail || "Signed in") + " · Offline or server unreachable"); authMessage("Could not reach the server. Working locally; click Save & Sync when you are back online.", true); }
  }
}

Storage.prototype.setItem = function(key, value) {
  originalSetItem.call(this, key, value);
  if (key === PROGRESS_STORAGE_KEY) markDirty();
};

window.learningHubAuth = signIn;
function bindAuthControls() {
  const register = document.getElementById("registerBtn");
  const login = document.getElementById("loginBtn");
  const logout = document.getElementById("logoutBtn");
  const sync = document.getElementById("syncNowBtn");
  if (!register || !login || !logout || !sync) {
    authMessage("Login controls could not initialize. Please reload the page.", true);
    return;
  }
  sync.onclick = () => syncProgress();
  register.onclick = () => signIn("register");
  login.onclick = () => signIn("login");
  logout.onclick = () => {
    dropSession();
    authMessage("Logged out. Your progress remains saved in this browser.");
  };
  restoreCloudSession();
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bindAuthControls, { once: true });
} else {
  bindAuthControls();
}
