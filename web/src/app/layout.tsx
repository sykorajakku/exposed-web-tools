import type { Metadata } from "next";
import { Barlow } from "next/font/google";
import SiteHeader from "@/app/components/site-header";
import "./globals.css";

const barlow = Barlow({
  subsets: ["latin"],
  weight: ["300", "400", "600", "700"],
  variable: "--font-barlow",
});

export const metadata: Metadata = {
  title: "Exposed Web Tools",
  description: "A starting point for Exposed Web Tools.",
  referrer: "no-referrer",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={barlow.variable}>
      <body>
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
