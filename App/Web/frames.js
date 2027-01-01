// Body for WKWebView.callAsyncJavaScript, executed in an isolated content world.
if (location.protocol !== "https:" || !/(^|\.)(fogplay|remoteplay)\.mts\.ru$/i.test(location.hostname))
  return "Для проверки откройте трансляцию МТС.";
const videos = [...document.querySelectorAll("video")];
const video = window.fogSource || videos.find(v=>v.srcObject?.getVideoTracks?.().length) ||
  videos.find(v=>v.srcObject) || videos.find(v=>v.currentSrc && !Number.isFinite(v.duration));
if (!video) {
  const hint = document.querySelector("canvas,iframe") ?
    "Плеер может использовать canvas или вложенную страницу." : "Нужна страница с уже открытым веб-плеером.";
  return "На основной странице видеопоток не найден. " + hint +
    " Отдельное приложение Remote Play здесь не проверяется.";
}
const track = video.srcObject?.getVideoTracks?.()[0];
const quality = () => video.getVideoPlaybackQuality?.().totalVideoFrames ?? video.webkitDecodedFrameCount;
const before = quality();
let count=0, id;
if (video.requestVideoFrameCallback) {
  const frame = () => { count++; id=video.requestVideoFrameCallback(frame); };
  id=video.requestVideoFrameCallback(frame);
}
await new Promise(r=>setTimeout(r,1500));
if (id!=null) video.cancelVideoFrameCallback(id);
const delta=quality()-before;
const lines=[video.videoWidth ? video.videoWidth+" × "+video.videoHeight : "Размер кадра неизвестен"];
if (track) lines.push(track.readyState==="ended" ? "Видеодорожка завершена" :
  track.muted ? "Нет данных на дорожке" : track.enabled ? "Дорожка включена" : "Дорожка отключена");
if (video.error) lines.push("Ошибка плеера "+video.error.code);
if (video.paused) lines.push("Воспроизведение на паузе");
if (count>0) lines.push("Новых кадров за 1,5 с — "+count+". Даже чёрный кадр может поступать с сервера.");
else if (delta>0) lines.push("Плеер обработал кадров — "+delta+". Показ на экране не подтверждён.");
else if (id!=null || Number.isFinite(delta)) lines.push("За 1,5 с новых кадров не обнаружено.");
else lines.push("Счётчик кадров недоступен.");
if (track?.readyState==="live" && !window.fogPreview) lines.push("При чёрном экране попробуйте «Другой вывод видео».");
return lines.join("\n");
