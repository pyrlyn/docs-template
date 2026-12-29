// pyrlyn/docs-template client script: theme, mobile nav, search, TOC highlight. No dependencies.
(function () {
  var root = document.documentElement;
  var KEY = "pyrlyn-docs-theme";
  function apply(theme) {
    if (theme === "dark") root.setAttribute("data-theme", "dark");
    else root.removeAttribute("data-theme");
    var btn = document.querySelector("[data-theme-toggle]");
    if (btn) btn.setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
  }
  var params = new URLSearchParams(location.search);
  var stored = null;
  try { stored = localStorage.getItem(KEY); } catch (e) {}
  apply(params.get("theme") || stored || "light");
  var toggle = document.querySelector("[data-theme-toggle]");
  if (toggle) toggle.addEventListener("click", function () {
    var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    apply(next);
    try { localStorage.setItem(KEY, next); } catch (e) {}
  });

  var navBtn = document.querySelector("[data-nav-toggle]");
  if (navBtn) navBtn.addEventListener("click", function () {
    var open = document.body.classList.toggle("nav-open");
    navBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });

  // Search over a static index written by the build (search-index.json).
  var input = document.querySelector("[data-search]");
  var panel = document.querySelector("[data-search-results]");
  var index = null;
  var base = (input && input.getAttribute("data-base")) || "";
  function loadIndex() {
    if (index) return Promise.resolve(index);
    return fetch(base + "search-index.json").then(function (r) { return r.json(); }).then(function (d) { index = d; return d; });
  }
  function render(q) {
    if (!panel) return;
    if (!q) { panel.hidden = true; panel.innerHTML = ""; return; }
    loadIndex().then(function (items) {
      var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      var hits = items.map(function (it) {
        var hay = (it.title + " " + it.path + " " + it.text).toLowerCase();
        var score = 0;
        for (var i = 0; i < terms.length; i++) {
          if (hay.indexOf(terms[i]) === -1) return null;
          if (it.title.toLowerCase().indexOf(terms[i]) !== -1) score += 3;
          score += 1;
        }
        return { it: it, score: score };
      }).filter(Boolean).sort(function (a, b) { return b.score - a.score; }).slice(0, 8);
      panel.innerHTML = "";
      if (!hits.length) {
        var e = document.createElement("div"); e.className = "empty"; e.textContent = "No results"; panel.appendChild(e);
      }
      hits.forEach(function (h) {
        var a = document.createElement("a");
        a.href = base + h.it.url; a.setAttribute("role", "option");
        a.textContent = h.it.title;
        var s = document.createElement("small"); s.textContent = h.it.path; a.appendChild(s);
        panel.appendChild(a);
      });
      panel.hidden = false;
    }).catch(function () { panel.hidden = true; });
  }
  if (input) {
    input.addEventListener("input", function () { render(input.value.trim()); });
    input.addEventListener("focus", function () { if (input.value.trim()) render(input.value.trim()); });
    document.addEventListener("keydown", function (ev) {
      if ((ev.key === "/" && document.activeElement !== input && !/input|textarea/i.test(document.activeElement.tagName)) ||
          ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k")) {
        ev.preventDefault(); input.focus();
      }
      if (ev.key === "Escape") { if (panel) panel.hidden = true; document.body.classList.remove("nav-open"); }
    });
    document.addEventListener("click", function (ev) {
      if (panel && !panel.contains(ev.target) && ev.target !== input) panel.hidden = true;
    });
  }

  // Highlight the TOC entry for the heading in view.
  var links = Array.prototype.slice.call(document.querySelectorAll(".toc a[href^='#']"));
  if (links.length && "IntersectionObserver" in window) {
    var map = {};
    links.forEach(function (a) { map[decodeURIComponent(a.getAttribute("href").slice(1))] = a; });
    var visible = {};
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { visible[en.target.id] = en.isIntersecting; });
      var current = null;
      Object.keys(map).forEach(function (id) { if (!current && visible[id]) current = id; });
      if (current) links.forEach(function (a) { a.classList.toggle("is-active", a === map[current]); });
    }, { rootMargin: "-72px 0px -70% 0px" });
    Object.keys(map).forEach(function (id) { var h = document.getElementById(id); if (h) obs.observe(h); });
  }
})();
