import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import AuthGuard from "@/components/auth-guard";
import UpdateBanner from "@/components/update-banner";
import DemoBanner from "@/components/demo-banner";
import { IS_DEMO } from "@/lib/demo/config";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: IS_DEMO ? "Dim Sum POS (Demo)" : "Dim Sum POS",
  description: IS_DEMO
    ? "Try the dim sum point-of-sale with sample data"
    : "Point-of-sale for a dim sum restaurant",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <UpdateBanner />
        <AuthGuard>{children}</AuthGuard>
        <DemoBanner />
      </body>
    </html>
  );
}
