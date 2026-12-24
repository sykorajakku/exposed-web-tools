import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Exposed Web Tools",
  description: "A starting point for Exposed Web Tools.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
