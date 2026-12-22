// Runs before first paint, so a dark theme never flashes white.
(function () {
  var saved = null;
  try {
    saved = localStorage.getItem("anneal-theme");
  } catch {
    /* storage is blocked */
  }
  var dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0b0b0d" : "#fafafa";
})();
