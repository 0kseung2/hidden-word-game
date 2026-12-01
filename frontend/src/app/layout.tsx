import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "히든 워드 × 꼬맨틀 | AI 의미 유사도 추리 게임",
  description:
    "데블스 플랜 히든 워드 1:1 심리전과 혼자 즐기는 꼬맨틀을 모바일 웹에서 바로 플레이하세요.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "히든워드",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#090b10",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className="dark">
      <body className="min-h-[100dvh] bg-[#090b10] text-slate-100 antialiased selection:bg-emerald-500/30">
        <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col bg-[#090b10] shadow-2xl shadow-black/60 sm:border-x sm:border-slate-800/60">
          {children}
        </div>
      </body>
    </html>
  );
}
