import type { Metadata } from "next";
import "@fontsource-variable/inter";
import { AppShell } from "@/components/app-shell";
import { THEME_SCRIPT } from "@/lib/theme-script";
import "./globals.css";

export const metadata: Metadata = {
  title: "VIDEO GENERATOR 3000",
  description: "Make captioned music videos from your songs and post them.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The script sets html.dark and data-rail before the first paint, so the server's markup differs on purpose.
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full font-sans">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
