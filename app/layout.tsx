import type { Metadata, Viewport } from "next";
import "./globals.css";
import TopNav from "@/components/TopNav";
import Sidebar from "@/components/Sidebar";
import AppIntro from "@/components/AppIntro";
import PrintWatermark from "@/components/PrintWatermark";
import PrintTextareas from "@/components/PrintTextareas";
import { MeProvider } from "@/components/MeProvider";
import NavRecorder from "@/components/NavRecorder";
import ResponsiveTables from "@/components/ResponsiveTables";

export const metadata: Metadata = {
  title: "Supreme Art ERP",
  description: "Supreme Art enterprise portal — HR, forms, reports, salary, KPI, procurement and station.",
};

// Phones: the page is laid out at the screen's own width (no pinch-zoomed desktop page); the browser bar matches the white top bar.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu:wght@500;700&display=swap" rel="stylesheet" />
      </head>
      <body>
        <MeProvider>
          <NavRecorder />
          <ResponsiveTables />
          <AppIntro />
          <PrintWatermark />
          <PrintTextareas />
          <TopNav />
          <div className="app-body" style={{ display: "flex", alignItems: "flex-start" }}>
            <Sidebar />
            <main className="app-main" style={{ flex: 1, minWidth: 0, minHeight: "calc(100vh - 56px)" }}>
              {children}
            </main>
          </div>
        </MeProvider>
      </body>
    </html>
  );
}
