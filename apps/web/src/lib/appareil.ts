/** iPhone ou iPad. L'iPad se présente souvent comme un Mac : son écran tactile le trahit. */
export function estIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || estIpad();
}
export function estIpad() {
  return /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

/** Vrai quand le site est ouvert comme une application, depuis son icône. */
export function estInstallee() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export type NavigateurIos =
  | 'safari-26' // iOS 26 et plus : « Partager » est rangé dans le bouton •••
  | 'safari'
  | 'chrome'
  | 'autre' // Firefox, Edge…
  | 'interne'; // page ouverte dans Facebook, Instagram, l'application Google… : installation impossible

export function navigateurIos(ua: string): NavigateurIos {
  if (/FBAN|FBAV|Instagram|musical_ly|Bytedance|TikTok|Snapchat|GSA\//.test(ua)) return 'interne';
  if (/CriOS/.test(ua)) return 'chrome';
  if (/FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|YaBrowser/.test(ua)) return 'autre';
  const version = ua.match(/Version\/(\d+)/);
  // Safari donne toujours sa version ; sans elle, c'est une page ouverte dans une autre application.
  if (!version) return 'interne';
  return Number(version[1]) >= 26 ? 'safari-26' : 'safari';
}
