import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Prowider — Lead Generation & Automatic Distribution",
  description:
    "Enterprise lead generation, automatic provider allocation, subscription management, and real-time distribution analytics.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
