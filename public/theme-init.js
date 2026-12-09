const systemTheme = matchMedia("(prefers-color-scheme: dark)");
try {
  const savedTheme = localStorage.getItem("certificate-verifier:theme");
  document.documentElement.dataset.theme =
    savedTheme === "dark" || savedTheme === "light"
      ? savedTheme
      : systemTheme.matches ? "dark" : "light";
} catch {
  document.documentElement.dataset.theme = systemTheme.matches ? "dark" : "light";
}
