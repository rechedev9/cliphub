export const APP_NAME = "SocialPro Studio";
export const DOWNLOAD_URL =
  "https://github.com/rechedev9/cliphub/releases/download/v5.44.0/ClipHub.Studio.Setup.5.44.0.exe";
export const RELEASE_VERSION = "v5.44.0";
export const INSTALLER_SIZE = "192 MB";
export const REPO_URL = "https://github.com/rechedev9/cliphub";
export const SERVICE_CONTACT_URL = "mailto:rechedev@hotmail.com";
export const SITE = "https://cliphub.rechedev.cloud";
export const RELEASE_URL = REPO_URL + "/releases/tag/" + RELEASE_VERSION;
export const INSTALLER = DOWNLOAD_URL.split("/").at(-1);
export const CHECKSUM = DOWNLOAD_URL.slice(0, DOWNLOAD_URL.lastIndexOf("/") + 1) + "SHA256SUMS.txt";
export const home = (en: boolean) => en ? "/en" : "/";
export const route = (en: boolean, slug: string) => (en ? "/en/" : "/") + slug;
export type Locale = { en: boolean };
