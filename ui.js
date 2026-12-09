const root = document.documentElement;
const toggle = document.querySelector(".theme-toggle");
const themeKey = "certificate-verifier:theme";

function applyTheme(theme) {
  root.dataset.theme = theme;
  toggle.setAttribute("aria-checked", String(theme === "dark"));
}

applyTheme(root.dataset.theme);
toggle.addEventListener("click", () => {
  const theme = root.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(theme);
  try {
    localStorage.setItem(themeKey, theme);
  } catch {
    // The toggle still works for the current page if storage is blocked.
  }
});

window.addEventListener("storage", (event) => {
  if (event.key === themeKey && ["dark", "light"].includes(event.newValue)) {
    applyTheme(event.newValue);
  }
});
