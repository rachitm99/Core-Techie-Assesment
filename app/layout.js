import "./globals.css";

export const metadata = {
  title: "Bright Smile Voice Agent",
  description: "WebRTC dental clinic AI call agent"
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}