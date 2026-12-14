// Theme and the settings panel. Loaded in <head> of every page so the theme is set before
// the first paint. The choice is kept in localStorage; until one is made the OS setting is used.

(() => {
  const KEY = "theme";
  const THEMES = [["light", "Light"], ["dark", "Dark"], ["strawberry", "Strawberry"]];
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: light)");

  function saved() {
    try {
      const v = localStorage.getItem(KEY);
      return THEMES.some(([t]) => t === v) ? v : null;
    } catch {
      return null; // storage blocked: fall back to the OS setting
    }
  }

  const apply = (theme) => (root.dataset.theme = theme);
  apply(saved() || (media.matches ? "light" : "dark"));

  // Follow the OS only while no explicit choice has been made.
  media.addEventListener("change", () => {
    if (!saved()) apply(media.matches ? "light" : "dark");
  });

  function choose(theme) {
    apply(theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {}
  }

  function build() {
    const topbar = document.querySelector(".topbar");
    if (!topbar) return;

    const NS = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(NS, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    const gear = document.createElementNS(NS, "path");
    gear.setAttribute(
      "d",
      "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" +
        "M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"
    );
    icon.append(gear);

    const wrap = document.createElement("div");
    wrap.className = "settings";

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "settings__toggle";
    toggle.setAttribute("aria-label", "Settings");
    toggle.setAttribute("aria-haspopup", "true");
    toggle.setAttribute("aria-expanded", "false");
    toggle.append(icon);

    const panel = document.createElement("div");
    panel.className = "settings__panel";
    panel.hidden = true;
    const title = document.createElement("h2");
    title.textContent = "Settings";
    const set = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = "Theme";
    const group = document.createElement("div");
    group.className = "segmented";
    for (const [value, label] of THEMES) {
      const l = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "theme";
      input.value = value;
      input.checked = root.dataset.theme === value;
      input.addEventListener("change", () => choose(value));
      const text = document.createElement("span");
      text.textContent = label;
      l.append(input, text);
      group.append(l);
    }
    set.append(legend, group);
    panel.append(title, set);
    wrap.append(toggle, panel);
    topbar.append(wrap);

    // Keep the radios right if the theme changes some other way (OS change, another tab).
    const sync = () => {
      for (const r of group.querySelectorAll("input")) r.checked = r.value === root.dataset.theme;
    };
    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    window.addEventListener("storage", (e) => {
      if (e.key === KEY && saved()) apply(saved());
    });

    const setOpen = (open) => {
      panel.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    };
    toggle.addEventListener("click", () => setOpen(panel.hidden));
    document.addEventListener("click", (e) => {
      if (!panel.hidden && !wrap.contains(e.target)) setOpen(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !panel.hidden) {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
})();
