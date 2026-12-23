"use client";

import { useEffect, useState } from "react";

import {
  INSTALLABLE_EVENT,
  LAUNCH_KEY,
  type InstallPromptEvent,
  type InstallWindow,
  type Launch,
} from "@/components/settings/install-boot";
import { Button } from "@/components/ui/Button";

/**
 * Whether 1826 is running as an app on this device, and a way to install it
 * when it is not. An app the browser installs gets 1826's own icon and dark
 * opening screen; a plain home-screen shortcut does not.
 */

type Opened =
  | { kind: "app"; by: string }
  | { kind: "fullscreen" }
  | { kind: "tab" };

interface Device {
  opened: Opened;
  platform: "android" | "ios" | "desktop";
  browser: string;
}

function browserName(): string {
  const ua = navigator.userAgent;
  if (/SamsungBrowser/.test(ua)) return "Samsung Internet";
  if (/Firefox|FxiOS/.test(ua)) return "Firefox";
  if (/EdgA|Edg\//.test(ua)) return "Edge";
  if (/OPR\/|Opera/.test(ua)) return "Opera";
  if ("brave" in navigator) return "Brave";
  if (/MiuiBrowser/.test(ua)) return "Mi Browser";
  if (/HeyTapBrowser|OppoBrowser|VivoBrowser|HuaweiBrowser/.test(ua)) return "the phone's own browser";
  if (/CriOS|Chrome\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "this browser";
}

function readDevice(): Device {
  const ua = navigator.userAgent;
  const platform = /Android/.test(ua) ? "android" : /iPhone|iPad|iPod/.test(ua) ? "ios" : "desktop";
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

  let launch: Launch | null = null;
  try {
    launch = JSON.parse(sessionStorage.getItem(LAUNCH_KEY) ?? "null") as Launch | null;
  } catch {
    launch = null;
  }
  const referrer = launch?.referrer ?? "";

  let opened: Opened;
  if (referrer.startsWith("android-app://org.chromium.webapk")) opened = { kind: "app", by: "Chrome" };
  else if (referrer.startsWith("android-app://")) opened = { kind: "app", by: referrer.slice(14).split("/")[0] };
  else if (standalone || launch?.standalone) opened = { kind: "fullscreen" };
  else opened = { kind: "tab" };

  return { opened, platform, browser: browserName() };
}

export function InstallStatus() {
  const [device, setDevice] = useState<Device | null>(null);
  const [offer, setOffer] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const w = window as InstallWindow;
    const readOffer = () => setOffer(w.__installPrompt ?? null);
    const onInstalled = () => {
      w.__installPrompt = undefined;
      setOffer(null);
      setInstalled(true);
    };

    setDevice(readDevice());
    readOffer();
    window.addEventListener(INSTALLABLE_EVENT, readOffer);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener(INSTALLABLE_EVENT, readOffer);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!offer) return;
    await offer.prompt();
    const { outcome } = await offer.userChoice;
    (window as InstallWindow).__installPrompt = undefined;
    setOffer(null);
    if (outcome === "accepted") setInstalled(true);
  }

  if (!device) return null;
  const { opened, platform, browser } = device;

  let line: string;
  let hint: string | null = null;

  if (opened.kind === "app") {
    line = `Installed as an app by ${opened.by}.`;
  } else if (platform === "ios") {
    line = opened.kind === "fullscreen" ? "On the home screen." : "Not on the home screen.";
    if (opened.kind === "tab") hint = "In Safari, tap Share, then Add to Home Screen.";
  } else if (opened.kind === "fullscreen") {
    line = "Opened full screen, but not by an installed app.";
    hint =
      platform === "android"
        ? "That is a home-screen shortcut (or a notification). A shortcut is drawn by the phone: its icon sits on a white plate and it opens on a white screen. Remove it, open 1826 in Chrome, and install it from Settings there."
        : null;
  } else if (installed) {
    line = "Installed. Open 1826 from its icon.";
  } else if (offer) {
    line = "Not installed on this device.";
  } else if (platform === "android" && browser !== "Chrome" && browser !== "Samsung Internet") {
    line = `${browser.charAt(0).toUpperCase()}${browser.slice(1)} can only add a shortcut, not install an app.`;
    hint = "A shortcut's icon sits on a white plate and opens on a white screen. Open 1826 in Chrome and install it from there.";
  } else {
    line = "Running in a browser tab.";
    hint =
      platform === "android"
        ? "If 1826 is already installed, open it from its icon. If not, use Install app in the browser's menu."
        : "If 1826 is already installed, open it from the app. If not, use the install icon in the address bar.";
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sec text-text-2">{line}</p>
      {hint ? <p className="text-sec text-text-3">{hint}</p> : null}
      {offer && !installed ? (
        <div>
          <Button variant="primary" onClick={install}>
            Install 1826
          </Button>
        </div>
      ) : null}
    </div>
  );
}
