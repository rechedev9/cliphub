import { bootCopy } from './language.ts';
import { escapeHtml } from './escaping.ts';

export const BOOT_SURFACE = '#121314';
export const BOOT_INK = '#f3f3f4';

export interface BootErrorScreen {
  language?: keyof typeof bootCopy;
  title: string;
  message: unknown;
  hint: string;
  logFile: string;
  logTail: string;
  retryUrl: string;
  closeOrphansUrl: string;
  offerCloseOrphans: boolean;
  chooseFolderUrl?: string;
  originalUrl?: string;
}

export function bootErrorScreenHtml(screen: BootErrorScreen): string {
  const language = screen.language ?? 'es';
  const copy = bootCopy[language];
  const close = {
    es: 'Cerrar el proceso anterior y reintentar', en: 'Close the previous process and try again',
    ru: 'Завершить предыдущий процесс и повторить', pt: 'Fechar o processo anterior e tentar novamente',
  };
  const closeOrphans = screen.offerCloseOrphans
    ? `<a class="retry" href="${screen.closeOrphansUrl}">${close[language]}</a> `
    : '';
  const chooseFolder = screen.chooseFolderUrl
    ? `<a class="retry" href="${screen.chooseFolderUrl}">${copy.chooseFolder}</a> `
    : '';
  const useOriginal = screen.originalUrl
    ? `<a class="retry" href="${screen.originalUrl}">${copy.useOriginal}</a> `
    : '';
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>
      body{font:15px/1.5 "Segoe UI",system-ui,sans-serif;background:${BOOT_SURFACE};color:${BOOT_INK};padding:2rem}
      a.retry{display:inline-block;margin-top:1rem;margin-right:.5rem;padding:.5rem 1rem;background:${BOOT_INK};color:${BOOT_SURFACE};
        font-weight:600;text-decoration:none;border-radius:6px}
    </style></head>
    <body>
      <h2>${escapeHtml(screen.title)}</h2>
      <p>${escapeHtml(screen.message)}</p>
      <p style="color:#b9babd">${screen.hint} ${copy.log}: ${escapeHtml(screen.logFile)}</p>
      ${closeOrphans}${chooseFolder}${useOriginal}<a class="retry" href="${screen.retryUrl}">${copy.retry}</a>
      <pre style="background:#1a1b1d;border:1px solid #2a2b2e;border-radius:6px;padding:1rem;overflow:auto;max-height:40vh;font-size:12px">${screen.logTail}</pre>
    </body></html>`;
}
