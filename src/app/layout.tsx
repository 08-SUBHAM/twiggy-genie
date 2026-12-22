import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — AI Food Ordering & MCP Commerce",
  description:
    "Order safe, diet-verified meals across 6 Indian cities via Genie AI or remote MCP.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased bg-[#faf9f6] text-stone-900">
        {children}
      </body>
    </html>
  );
}
