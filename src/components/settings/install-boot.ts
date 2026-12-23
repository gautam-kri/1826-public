/**
 * How this session was opened, and the browser's offer to install the app.
 *
 * Both have to be caught before React runs: `document.referrer` is only
 * meaningful on the first page of a launch — an app Chrome installed (a
 * WebAPK) opens with `android-app://org.chromium.webapk.…` — and
 * `beforeinstallprompt` can fire before any component has mounted.
 * `INSTALL_BOOT_SCRIPT` runs inline from the root layout and parks both.
 */

export const LAUNCH_KEY = "1826:launch";
export const INSTALLABLE_EVENT = "1826:installable";

export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallWindow = Window & { __installPrompt?: InstallPromptEvent };

export interface Launch {
  referrer: string;
  standalone: boolean;
}

export const INSTALL_BOOT_SCRIPT = `try{if(!sessionStorage.getItem("${LAUNCH_KEY}"))sessionStorage.setItem("${LAUNCH_KEY}",JSON.stringify({referrer:document.referrer,standalone:matchMedia("(display-mode: standalone)").matches||navigator.standalone===true}))}catch(e){}window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__installPrompt=e;window.dispatchEvent(new Event("${INSTALLABLE_EVENT}"))});`;
