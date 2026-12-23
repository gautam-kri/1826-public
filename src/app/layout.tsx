import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";

import { INTRO_SKIP_SCRIPT } from "@/components/intro/flag";
import { Intro } from "@/components/intro/Intro";
import { AppShell } from "@/components/nav/AppShell";
import { INSTALL_BOOT_SCRIPT } from "@/components/settings/install-boot";
import { ConfirmProvider } from "@/components/ui/Confirm";
import { ToastProvider } from "@/components/ui/Toast";

import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "1826",
  description: "A plan of 1,826 days, one checklist at a time.",
  applicationName: "1826",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "1826",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/rosette-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/rosette-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/rosette-apple-180.png", sizes: "180x180", type: "image/png" }],
  },
  formatDetection: { telephone: false, date: false, address: false, email: false },
};

export const viewport: Viewport = {
  themeColor: "#0E0F11",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The pre-paint script below may mark <html data-intro>, hence suppressHydrationWarning.
    // The inline background paints dark before any stylesheet arrives, so a cold start never flashes white.
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable}`}
      style={{ backgroundColor: "#0E0F11" }}
      suppressHydrationWarning
    >
      <body className="min-h-dvh bg-bg text-text antialiased" style={{ backgroundColor: "#0E0F11" }}>
        <script dangerouslySetInnerHTML={{ __html: INTRO_SKIP_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INSTALL_BOOT_SCRIPT }} />
        <ToastProvider>
          <ConfirmProvider>
            <AppShell>{children}</AppShell>
          </ConfirmProvider>
        </ToastProvider>
        <Intro />
      </body>
    </html>
  );
}
