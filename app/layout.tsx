import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "YC App Engine",
  description: "Generate and score YC-style application answers from founder and idea context."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
