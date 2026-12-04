import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: {
    default: "Bimbel Agape · Learning Center",
    template: "%s · Bimbel Agape",
  },
  description: "Portal pembelajaran dan operasional Bimbel Agape.",
  robots: { index: false, follow: false },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
