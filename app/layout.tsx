import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Image Editor",
  description: "Local image editor: upload, analyze via claude CLI, edit on Canvas, export PNG.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
