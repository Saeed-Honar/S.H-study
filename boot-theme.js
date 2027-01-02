try {
  if (localStorage.getItem("elitemd_theme_v2") === "dark") {
    document.documentElement.classList.add("theme-dark-boot");
    var mt = document.querySelector('meta[name="theme-color"]');
    if (mt) mt.setAttribute("content", "#151514");
    var ms = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (ms) ms.setAttribute("content", "black");
  }
} catch (_) {}
