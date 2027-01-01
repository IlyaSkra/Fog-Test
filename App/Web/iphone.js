// Isolated WebKit content world, main frame only. Never start an order.
(() => {
  if (location.origin !== "https://fogplay.mts.ru") return;
  // The official /comp/ stylesheet replaces the browser player with an
  // app link at <=1023 CSS pixels. Use its desktop layout on phones too.
  if (/^\/comp\/?$/.test(location.pathname)) {
    const screen=document.querySelector('video#stream.game-screen');
    const start=document.querySelector('.desktop_ui [data="start_btn"]');
    const mobile=document.querySelector('.play__mobile.mobile_ui');
    if (!screen || !start || !mobile || window.fogToggleLayout) return;
    const body=document.body;
    const suppliedDesktop=body.classList.contains("desktop-client");
    const style=document.createElement("style");
    style.textContent=`
      html:has(body[data-fog-web]),body[data-fog-web] {height:100%;margin:0}
      body[data-fog-web] #stream,body[data-fog-web] #canvas-mirror {
        width:100% !important;height:100% !important;object-fit:contain;position:fixed;inset:0
      }
      body[data-fog-web] [data="start_btn"] {touch-action:manipulation}
      @media(max-width:1023px) {
        body[data-fog-web] #information-cards {display:none}
        body[data-fog-web] #center-content {height:100%;transform:translateY(-50%)}
        body[data-fog-web] .desktop_ui .main_action_text {
          width:100%;left:0;transform:none;text-align:center;line-height:1.2;font-size:18px
        }
        body[data-fog-web] .desktop_ui .section__timeout {max-width:95vw;white-space:nowrap}
        body[data-fog-web] .desktop_ui .footer_menu {max-width:100%;font-size:12px}
        body[data-fog-web] .desktop_ui .main_logo {max-width:100%}
      }
      @media(max-height:500px) {
        body[data-fog-web] .desktop_ui .main_action_btn {transform:scale(.75)}
        body[data-fog-web] .desktop_ui .main_action_text {top:calc(50% + 66px)}
        body[data-fog-web] .desktop_ui .section__timeout {transform:translate(-50%,-108px)}
        body[data-fog-web] .desktop_ui .form-field__switch {top:calc(50% + 96px)}
        body[data-fog-web] .desktop_ui .main_logo {transform:scale(.73);transform-origin:left top}
      }
    `;
    document.head.append(style);
    // Keep the site's own controls, visibility state, billing and click handlers.
    // In particular, do not click Connect or remove the hidden attribute.
    screen.playsInline=true;
    function layout(web) {
      body.classList.toggle("desktop-client",web || suppliedDesktop);
      body.toggleAttribute("data-fog-web",web);
    }
    layout(true);
    window.fogToggleLayout=()=>{
      if(suppliedDesktop || innerWidth>1023)return "На такой ширине сайт уже показывает веб-версию.";
      if(!screen.hidden || screen.srcObject || window.fogPreview || window.fogStopPad)
        return "Менять вид можно только до подключения. Аренда не остановлена.";
      const web=!body.hasAttribute("data-fog-web");
      layout(web);
      return web?"Включён веб-плеер. Для подключения нажмите кнопку на сайте.":
        "Включён мобильный вид. Здесь можно скопировать ссылку, если МТС её показывает.";
    };
    return;
  }
  const selector = 'dialog#desktop-app-modal[data-name="mac-app"]';
  const decorate = () => {
    const dialog = document.querySelector(selector);
    const action = dialog?.querySelector(".dialog__close-button--third");
    if (!action || dialog.querySelector("[data-fog-iphone]") ||
        !/продолжить\s+в\s+браузере/i.test(action.textContent)) return;
    const hint = document.createElement("p");
    hint.dataset.fogIphone = "1";
    hint.textContent = "На iPhone выберите браузер. Аренда ПК может быть платной.";
    hint.style.cssText = "font:500 14px/1.35 -apple-system,system-ui;color:#c3eaff;margin:12px auto 4px;max-width:35ch;text-align:center";
    action.style.setProperty("background", "#a3f4db", "important");
    action.style.setProperty("color", "#092830", "important");
    action.style.cssText += ";border-radius:14px;min-height:44px;display:flex;align-items:center;justify-content:center;padding:8px 12px;box-sizing:border-box";
    action.after(hint);
    watcher.disconnect();
  };
  const watcher = new MutationObserver(decorate);
  watcher.observe(document.documentElement, {subtree:true, childList:true});
  decorate();
  setTimeout(() => watcher.disconnect(), 20000);
})();
