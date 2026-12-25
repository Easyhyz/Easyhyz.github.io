/**
 * 仅在个人网站的子路径（/textbook-lens/）下显示返回条。
 * 本地直接跑书镜时不显示，保持原样。
 */
(function () {
  try {
    if (!/\/textbook-lens\//.test(window.location.pathname)) return;
    if (document.querySelector("[data-easy-back]")) return;

    var bar = document.createElement("div");
    bar.setAttribute("data-easy-back", "true");
    bar.style.cssText =
      "position:fixed;left:0;right:0;top:0;z-index:9999;display:flex;align-items:center;" +
      "justify-content:space-between;gap:12px;padding:6px 14px;background:rgba(5,6,15,0.92);" +
      "border-bottom:1px solid #2a3a66;font-family:Consolas,Menlo,monospace;font-size:12px;" +
      "color:#93a3c9;backdrop-filter:blur(8px)";

    var link = document.createElement("a");
    link.href = "../index.html";
    link.textContent = "< 返回 Easy.dev";
    link.style.cssText = "color:#4de3ff;text-decoration:none;font-weight:700";

    var tag = document.createElement("span");
    tag.textContent = "TEXTBOOK LENS · ONLINE";
    tag.style.cssText = "color:#ff2a45;letter-spacing:.14em";

    bar.appendChild(link);
    bar.appendChild(tag);

    var spacer = document.createElement("div");
    spacer.style.cssText = "height:34px";

    document.body.insertBefore(spacer, document.body.firstChild);
    document.body.insertBefore(bar, document.body.firstChild);
  } catch (e) {
    /* 装饰条失败不影响使用 */
  }
})();
