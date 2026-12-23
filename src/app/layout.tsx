import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/theme";

export const metadata: Metadata = {
  title: { default: "AI Business Manager Africa", template: "%s · AI Business Manager Africa" },
  description: "Manage sales, money, stock, customers and staff from one place, with an assistant that answers from your own records.",
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f6f8f6" }, { media: "(prefers-color-scheme: dark)", color: "#0e1412" }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body><ThemeProvider>{children}<Toaster position="top-center" richColors closeButton theme="system" /></ThemeProvider></body>
    </html>
  );
}
