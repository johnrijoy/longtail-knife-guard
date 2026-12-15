import type { ReactNode } from "react";
import "./globals.css";
import Nav from "@/components/Nav";
import { ApiLogProvider, ApiPanel } from "@/components/ApiLog";

export const metadata = {
  title: "Knife Guard",
  description: "The dip bid that refunds itself if the pool rugs before it fills. Solana devnet.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ApiLogProvider>
          <Nav />
          <main>
            {children}
            <ApiPanel />
          </main>
        </ApiLogProvider>
        <footer className="attribution">
          Data by <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a> · Devnet only · Test USDC, no real money · Not financial advice
        </footer>
      </body>
    </html>
  );
}
