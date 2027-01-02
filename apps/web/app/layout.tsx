import type { Metadata } from "next";
import { Geist, Geist_Mono, Space_Grotesk } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import Providers from "./providers";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "Velora — Your Financial Clarity",
    template: "%s · Velora",
  },
  description: "Track spending, set budgets, and see where every rupee goes.",
};

// The production Clerk instance lives on a Vercel subdomain we can't add DNS
// records to, so the browser reaches Clerk through our own /__clerk proxy
// (see proxy.ts). The dev instance (pk_test_) talks to Clerk directly.
const clerkProxyUrl = (process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '').startsWith('pk_live_')
  ? (process.env.NEXT_PUBLIC_CLERK_PROXY_URL ?? 'https://velora-personal-assistant.vercel.app/__clerk')
  : undefined;

// Runs before first paint so dark-mode users don't see a white flash while
// React loads. Same rule as ThemeContext: a saved 'dark'/'light' wins,
// otherwise follow the OS. The key must match THEME_KEY in ThemeContext (a
// 'use client' module, so its exports can't be imported into this server file).
const themeScript = `(function(){try{var t=localStorage.getItem('velora-theme');var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark');}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider proxyUrl={clerkProxyUrl}>
      <html
        lang="en"
        className={`${geistSans.variable} ${geistMono.variable} ${spaceGrotesk.variable} h-full antialiased`}
        suppressHydrationWarning
      >
        <head>
          <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        </head>
        <body className="min-h-full flex flex-col">
          <Providers>{children}</Providers>
        </body>
      </html>
    </ClerkProvider>
  );
}
