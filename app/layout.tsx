import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { PwaRegistrar } from "@/components/PwaRegistrar";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "VillaConecta — Villa Carolina",
  description:
    "PWA de participación cívica y gestión barrial para Villa Carolina (Barranquilla).",
  manifest: "/manifest.json",
  applicationName: "VillaConecta",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "VillaConecta",
  },
  icons: {
    icon: [
      { url: "/icon.svg?v=2", type: "image/svg+xml" },
      {
        url: "/icons/icon-192x192.png?v=2",
        sizes: "192x192",
        type: "image/png",
      },
      {
        url: "/icons/icon-512x512.png?v=2",
        sizes: "512x512",
        type: "image/png",
      },
    ],
    shortcut: ["/icon.svg?v=2"],
    apple: [
      {
        url: "/icons/apple-touch-icon.png?v=2",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#0B1C38",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#f4f7f9] text-[#0b1c38] flex flex-col">
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
