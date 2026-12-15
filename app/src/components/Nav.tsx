"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ApiToggle } from "./ApiLog";

export default function Nav() {
  const path = usePathname();
  return (
    <header className="nav">
      <Link href="/" className="brand">🔪🛡️ Knife Guard</Link>
      <nav>
        <Link href="/" className={path === "/" ? "active" : ""}>Place a guarded bid</Link>
        <Link href="/replay" className={path === "/replay" ? "active" : ""}>Replay: real rugs</Link>
      </nav>
      <ApiToggle />
    </header>
  );
}
