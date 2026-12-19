// Learning Hub - visual helpers only. Reads what the page already shows and decorates it.
// It never changes progress data, storage, login or sync. Wrapped so a failure here cannot affect the app.
(function () {
  try {
    const $ = id => document.getElementById(id);
    const watch = (el, opts, fn) => { if (el) new MutationObserver(fn).observe(el, opts); };

    function ring() {
      const stats = document.querySelector(".stats"), p = $("percent");
      if (stats && p) stats.style.setProperty("--pct", parseInt(p.textContent, 10) || 0);
    }
    function syncDot() {
      const el = $("syncState"); if (!el) return;
      const t = el.textContent.toLowerCase();
      let s = "idle";
      if (/not signed in/.test(t)) s = "off";
      else if (/failed|expired|offline|unreachable/.test(t)) s = "bad";
      else if (/unsynced/.test(t)) s = "warn";
      else if (/syncing|loading|waking/.test(t)) s = "busy";
      else if (/saved & synced|loaded from cloud/.test(t)) s = "ok";
      el.dataset.state = s;
    }
    function account() {
      const out = $("logoutBtn");
      document.body.classList.toggle("signed-in", !!out && !out.hidden);
    }
    function phaseBars() {
      document.querySelectorAll("#roadmap .phase").forEach(ph => {
        if (ph.querySelector(".pbar")) return;
        const head = ph.querySelector(".head"), count = ph.querySelector(".head > small");
        const m = count && count.textContent.match(/(\d+)\s*\/\s*(\d+)/);
        if (!head || !m) return;
        const a = +m[1], b = +m[2] || 1;
        const bar = document.createElement("div");
        bar.className = "pbar";
        bar.innerHTML = '<i style="width:' + Math.round(a / b * 100) + '%"></i>';
        head.appendChild(bar);
        if (a === b) ph.classList.add("complete");
      });
    }

    watch($("percent"), { childList: true, characterData: true, subtree: true }, ring);
    watch($("syncState"), { childList: true, characterData: true, subtree: true }, syncDot);
    watch($("logoutBtn"), { attributes: true, attributeFilter: ["hidden"] }, account);
    watch($("roadmap"), { childList: true }, phaseBars);
    ring(); syncDot(); account(); phaseBars();
  } catch (e) { /* design only - ignore */ }
})();
