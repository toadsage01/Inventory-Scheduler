import type { Metadata, Viewport } from "next";
import {
  Geist,
  Geist_Mono,
  IBM_Plex_Mono,
  Instrument_Serif,
  Montserrat,
  Nunito_Sans,
  Space_Grotesk,
} from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Avenir is the brand face; Nunito Sans is its closest free relative and
// covers every machine that doesn't ship Avenir.
const avenirFallback = Nunito_Sans({
  variable: "--font-avenir-fallback",
  subsets: ["latin"],
});

// The editorial trio from the approved Studio OS concepts: Space Grotesk
// carries the big display headlines, Instrument Serif italic is the
// human voice that answers them, and IBM Plex Mono sets the small
// uppercase labels that hold the grid together.
const brandDisplay = Space_Grotesk({
  variable: "--font-brand-display",
  subsets: ["latin"],
  weight: ["500", "700"],
});

const brandSerif = Instrument_Serif({
  variable: "--font-brand-serif",
  subsets: ["latin"],
  style: ["normal", "italic"],
  weight: "400",
});

const brandMono = IBM_Plex_Mono({
  variable: "--font-brand-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

// "Studio" beside the praper wordmark: Montserrat is the closest free face
// to the wordmark's geometric bold.
const brandWord = Montserrat({
  variable: "--font-brand-word",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Praper Studio",
  description:
    "One shared booking calendar for every team that uses the studio gear.",
  icons: {
    icon: "/icon.svg",
  },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#191919" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${avenirFallback.variable} ${brandDisplay.variable} ${brandSerif.variable} ${brandMono.variable} ${brandWord.variable} antialiased bg-background text-foreground`}
      >
        {children}
      </body>
    </html>
  );
}
