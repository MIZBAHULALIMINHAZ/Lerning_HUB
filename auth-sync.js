const API_BASE = "https://lerning-hub-api.onrender.com";
const TOKEN_KEY = "learning-hub-token-v1";
const PROGRESS_STORAGE_KEY = "learning-hub-progress-v1";
let token = localStorage.getItem(TOKEN_KEY) || "";
let syncTimer = null;

const authMessage = (message, error = false) => {
  const el = document.getElementById("authMsg");
  if (el) { el.textContent = message; el.style.color = error ? "#ff9b9b" : "var(--muted)"; }
};
const authUI = (email = "") => {
  const signed = !!token;
  ["authEmail", "authPassword", "registerBtn", "loginBtn"].forEach(id => {
    const el = document.getElementById(id); if (el) el.hidden = signed;
  });
  const logout = document.getElementById("logoutBtn"); if (logout) logout.hidden = !signed;
  const sync = document.getElementById("syncNowBtn"); if (sync) sync.hidden = !signed;
  const state = document.getElementById("syncState");
  if (state) state.textContent = signed ? (email || "Signed in") + " · Cloud sync enabled" : "Not signed in · Local save active";
};
async function api(path, method = "GET", body) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(API_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || "Request failed (" + response.status + ")");
  return data;
}
const DIRTY_KEY = "learning-hub-progress-dirty-v1";
const originalSetItem = Storage.prototype.setItem;
let changeSeq = 0;
let syncing = false;
let syncAgain = false;
const readLocal = () => { try { return JSON.parse(localStorage.getItem(PROGRESS_STORAGE_KEY) || "{}"); } catch { return {}; } };
// Writes progress without triggering the change hook below, so a sync never schedules another sync.
const writeLocal = progress => originalSetItem.call(localStorage, PROGRESS_STORAGE_KEY, JSON.stringify(progress));
const isDone = v => v === true || (!!v && typeof v === "object" && v.status === "Completed");
// Union of completed topics; used only when first linking this browser to an account.
function mergeCompleted(remote, local) {
  const merged = {};
  for (const key of new Set([...Object.keys(remote || {}), ...Object.keys(local || {})])) {
    if (isDone((remote || {})[key]) || isDone((local || {})[key])) merged[key] = true;
  }
  return merged;
}
async function syncProgress() {
  if (!token) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  const state = document.getElementById("syncState");
  try {
    if (state) state.textContent = "Syncing…";
    const seq = changeSeq;
    if (localStorage.getItem(DIRTY_KEY)) {
      // This browser has unsynced edits (including un-checks): it is the source of truth.
      await api("/api/progress", "PUT", { progress: readLocal() });
      if (seq === changeSeq) localStorage.removeItem(DIRTY_KEY);
    } else {
      // Nothing changed here: take the cloud copy so edits from other devices show up.
      const cloud = await api("/api/progress");
      if (seq === changeSeq && !localStorage.getItem(DIRTY_KEY)) writeLocal(cloud.progress || {});
    }
    if (state) state.textContent = "Saved & synced";
    if (typeof render === "function") render();
  } catch (error) {
    if (state) state.textContent = "Sync failed";
    authMessage("Cloud sync failed: " + error.message, true);
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; syncProgress(); }
  }
}
async function linkLocalProgress() {
  const cloud = await api("/api/progress");
  writeLocal(mergeCompleted(cloud.progress, readLocal()));
  originalSetItem.call(localStorage, DIRTY_KEY, "1");
  await syncProgress();
}
function scheduleProgressSync() { if (token) { clearTimeout(syncTimer); syncTimer = setTimeout(syncProgress, 700); } }
async function signIn(mode) {
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  if (!email || password.length < 8) return authMessage("Enter a valid email and a password with at least 8 characters.", true);
  authMessage("Connecting…");
  try {
    const result = await api("/api/auth/" + mode, "POST", { email, password });
    token = result.access_token; localStorage.setItem(TOKEN_KEY, token);
    await linkLocalProgress();
    authUI(result.email);
    authMessage(mode === "register" ? "Account created. Existing browser progress was synced." : "Logged in. Browser and cloud progress were merged.");
    if (typeof render === "function") render();
  } catch (error) { token = ""; localStorage.removeItem(TOKEN_KEY); authUI(); authMessage(error.message, true); }
}
async function restoreCloudSession() {
  if (!token) return authUI();
  try {
    const me = await api("/api/auth/me");
    authUI(me.email); await syncProgress();
    if (typeof render === "function") render();
  } catch { token = ""; localStorage.removeItem(TOKEN_KEY); authUI(); authMessage("Session expired. Please log in again.", true); }
}

// The page saves progress with localStorage.setItem: mark it as an unsynced local edit.
Storage.prototype.setItem = function(key, value) {
  originalSetItem.call(this, key, value);
  if (key === PROGRESS_STORAGE_KEY && this === localStorage) {
    changeSeq++;
    originalSetItem.call(this, DIRTY_KEY, "1");
    scheduleProgressSync();
  }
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
    token = "";
    localStorage.removeItem(TOKEN_KEY);
    authUI();
    authMessage("Logged out. Your progress remains saved in this browser.");
  };
  restoreCloudSession();
  window.addEventListener("focus", () => { if (token) syncProgress(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && token) syncProgress(); });
  window.setInterval(() => { if (token && !document.hidden) syncProgress(); }, 30000);
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bindAuthControls, { once: true });
} else {
  bindAuthControls();
}
