import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cleaner Management API",
  description: "Backend API for the Cleaner Management System",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
