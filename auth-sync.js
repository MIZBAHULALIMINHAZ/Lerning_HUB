const API_BASE = "https://lerning-hub-api.onrender.com";
const TOKEN_KEY = "learning-hub-token-v1";
const PROGRESS_STORAGE_KEY = "learning-hub-progress-v1";
let token = localStorage.getItem(TOKEN_KEY) || "";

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
  if (state) state.textContent = signed ? (email || "Signed in") + " · Cloud sync enabled" : "Not signed in · Cloud sync off";
};
async function api(path, method = "GET", body) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(API_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || "Request failed (" + response.status + ")");
  return data;
}
let dirty = false, syncing = false;
async function syncProgress() {
  if (!token) { authMessage("Please log in first to save & sync.", true); return; }
  if (syncing) return;
  syncing = true;
  const state = document.getElementById("syncState");
  const btn = document.getElementById("syncNowBtn");
  try {
    if (btn) btn.disabled = true;
    if (state) state.textContent = "Syncing…";
    const cloud = await api("/api/progress");
    const local = JSON.parse(localStorage.getItem(PROGRESS_STORAGE_KEY) || "{}");
    const remote = cloud.progress || {};
    const merged = {};
    for (const key of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const a = remote[key], b = local[key];
      const doneA = a === true || (a && typeof a === "object" && a.status === "Completed");
      const doneB = b === true || (b && typeof b === "object" && b.status === "Completed");
      if (doneA || doneB) merged[key] = true;
    }
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(merged));
    await api("/api/progress", "PUT", { progress: merged });
    dirty = false;
    if (state) state.textContent = "Saved & synced";
    authMessage("");
    if (typeof render === "function") render();
  } catch (error) {
    if (state) state.textContent = "Sync failed";
    authMessage("Cloud sync failed: " + error.message, true);
  } finally {
    syncing = false;
    if (btn) btn.disabled = false;
  }
}
// Changes are only marked as "not yet synced" - nothing is sent until the button is clicked.
function markDirty() {
  if (!token) return;
  dirty = true;
  const state = document.getElementById("syncState");
  if (state) state.textContent = "Unsynced changes · click Save & Sync";
}
async function signIn(mode) {
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  if (!email || password.length < 8) return authMessage("Enter a valid email and a password with at least 8 characters.", true);
  authMessage("Connecting…");
  try {
    const result = await api("/api/auth/" + mode, "POST", { email, password });
    token = result.access_token; localStorage.setItem(TOKEN_KEY, token);
    authUI(result.email);
    authMessage(mode === "register" ? "Account created. Click Save & Sync to upload your progress." : "Logged in. Click Save & Sync to merge your progress with the cloud.");
  } catch (error) { token = ""; localStorage.removeItem(TOKEN_KEY); authUI(); authMessage(error.message, true); }
}
async function restoreCloudSession() {
  if (!token) return authUI();
  try {
    const me = await api("/api/auth/me");
    authUI(me.email);
  } catch { token = ""; localStorage.removeItem(TOKEN_KEY); authUI(); authMessage("Session expired. Please log in again.", true); }
}

const originalSetItem = Storage.prototype.setItem;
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
    token = "";
    localStorage.removeItem(TOKEN_KEY);
    authUI();
    authMessage("Logged out. Your progress remains saved in this browser.");
  };
  restoreCloudSession();
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bindAuthControls, { once: true });
} else {
  bindAuthControls();
}
