if (location.origin !== "https://fogplay.mts.ru" || !/^\/comp\/?$/.test(location.pathname)) return "Откройте страницу подключения Fog Play.";
return window.fogToggleLayout?.() || "Веб-плеер на странице не найден. Проверьте срок действия ссылки.";
