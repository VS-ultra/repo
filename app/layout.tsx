import type { ReactNode } from "react";

export const metadata = {
  title: "Polza — Companies",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          margin: 0,
          background: "#ffffff",
          color: "#111111",
          colorScheme: "light",
        }}
      >
        {children}
      </body>
    </html>
  );
}
