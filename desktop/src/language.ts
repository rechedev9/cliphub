import { PRODUCT_NAME } from './product-name.ts';
import * as fs from 'node:fs';
import { isLanguage } from './studio-settings-ipc.ts';

export function readLanguage(file: string): keyof typeof bootCopy {
  try {
    const value = fs.readFileSync(file, 'utf8').trim();
    if (isLanguage(value)) return value;
  } catch { return 'es'; }
  return 'es';
}

export function saveLanguage(file: string, value: keyof typeof bootCopy): boolean {
  try {
    fs.writeFileSync(file, value);
    return true;
  } catch {
    return false;
  }
}

export const bootCopy = {
  es: {
    crash: 'La interfaz se ha bloqueado repetidamente', restart: `Cierra ${PRODUCT_NAME} y vuelve a abrirlo. Si el problema persiste, revisa el registro.`,
    start: 'Arrancando los servicios locales…', prepare: 'Preparando', ready: 'Casi listo…',
    tools: 'Preparando herramientas (solo el primer arranque)…', retry: 'Reintentar', log: 'Registro completo',
    title: `${PRODUCT_NAME} no pudo arrancar`, stopped: `${PRODUCT_NAME} se ha detenido`,
    hint: 'Si un antivirus ha puesto en cuarentena archivos de SocialPro, restáuralos y vuelve a abrir la app.',
    reopen: 'El servicio local se detuvo de forma inesperada. Cierra y vuelve a abrir la app.',
    moving: 'Copiando la biblioteca…', verifying: 'Verificando la copia…', chooseFolder: 'Elegir carpeta', useOriginal: 'Usar la copia original',
    dataMissing: 'No se encuentra la carpeta de datos', dataHint: 'Conecta el disco y reintenta, o elige dónde está la biblioteca.',
  },
  en: {
    crash: 'The interface crashed repeatedly', restart: `Close and reopen ${PRODUCT_NAME}. If the problem persists, check the log.`,
    start: 'Starting local services…', prepare: 'Preparing', ready: 'Almost ready…',
    tools: 'Preparing tools for first launch…', retry: 'Try again', log: 'Full log',
    title: `${PRODUCT_NAME} could not start`, stopped: `${PRODUCT_NAME} stopped`,
    hint: 'If antivirus software quarantined SocialPro files, restore them and reopen the app.',
    reopen: 'The local service stopped unexpectedly. Close and reopen the app.',
    moving: 'Copying the library…', verifying: 'Verifying the copy…', chooseFolder: 'Choose folder', useOriginal: 'Use the original copy',
    dataMissing: 'The data folder cannot be found', dataHint: 'Connect the disk and try again, or choose where the library is.',
  },
  ru: {
    crash: 'Повторный сбой интерфейса', restart: `Перезапустите ${PRODUCT_NAME}. Если ошибка повторится, проверьте журнал.`,
    start: 'Запуск локальных служб…', prepare: 'Подготовка', ready: 'Почти готово…',
    tools: 'Подготовка инструментов при первом запуске…', retry: 'Повторить', log: 'Полный журнал',
    title: `Не удалось запустить ${PRODUCT_NAME}`, stopped: `${PRODUCT_NAME} остановлена`,
    hint: 'Если антивирус поместил файлы SocialPro в карантин, восстановите их и снова откройте приложение.',
    reopen: 'Локальная служба неожиданно остановилась. Закройте и снова откройте приложение.',
    moving: 'Копирование библиотеки…', verifying: 'Проверка копии…', chooseFolder: 'Выбрать папку', useOriginal: 'Открыть исходную копию',
    dataMissing: 'Папка данных не найдена', dataHint: 'Подключите диск и повторите или укажите, где находится библиотека.',
  },
  pt: {
    crash: 'A interface falhou várias vezes', restart: `Feche e abra o ${PRODUCT_NAME} novamente. Se o problema persistir, verifique o registro.`,
    start: 'Iniciando serviços locais…', prepare: 'Preparando', ready: 'Quase pronto…',
    tools: 'Preparando ferramentas para o primeiro uso…', retry: 'Tentar novamente', log: 'Registro completo',
    title: `Não foi possível iniciar o ${PRODUCT_NAME}`, stopped: `O ${PRODUCT_NAME} parou`,
    hint: 'Se o antivírus colocou arquivos do SocialPro em quarentena, restaure-os e abra o aplicativo novamente.',
    reopen: 'O serviço local parou inesperadamente. Feche e abra o aplicativo novamente.',
    moving: 'Copiando a biblioteca…', verifying: 'Verificando a cópia…', chooseFolder: 'Escolher pasta', useOriginal: 'Usar a cópia original',
    dataMissing: 'A pasta de dados não foi encontrada', dataHint: 'Conecte o disco e tente novamente, ou escolha onde está a biblioteca.',
  },
};
