"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ApiToggle } from "./ApiLog";

export default function Nav() {
  const path = usePathname();
  return (
    <header className="nav">
      <Link href="/" className="brand">🔪🛡️ Knife Guard <span className="net">DEVNET</span></Link>
      <nav>
        <Link href="/" className={path === "/" ? "active" : ""}>Bid</Link>
        <Link href="/replay" className={path === "/replay" ? "active" : ""}>Replay</Link>
      </nav>
      <ApiToggle />
    </header>
  );
}
