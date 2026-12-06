import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ULTRON",
  description: "ULTRON personal desktop AI assistant.",
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased dark">
      <body className="min-h-full bg-black text-zinc-100 hud-grid flex flex-col selection:bg-[#ff3046]/40">
        {children}
      </body>
    </html>
  );
}
