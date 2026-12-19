import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Countersign",
  description: "Compare offers and approve simulated purchases under server-enforced spending rules.",
};

const nav = [
  { href: "/", label: "Console" },
  { href: "/orders", label: "Orders" },
  { href: "/policy", label: "Policy" },
  { href: "/traces", label: "Traces" },
  { href: "/audit", label: "Audit" },
  { href: "/connect", label: "Connect" },
];

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="bg-white text-neutral-900">
      <body className="bg-white text-neutral-900 antialiased">
        <header className="border-b border-neutral-200 bg-white">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
            <span className="font-semibold tracking-tight">Countersign</span>
            <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">
              Simulated store
            </span>
            <nav aria-label="Main" className="grid w-full grid-cols-3 text-center text-sm text-neutral-700 sm:flex sm:w-auto sm:gap-x-3">
              {nav.map((n) => (
                <Link key={n.href} href={n.href} className="rounded px-1 py-2.5 hover:bg-neutral-100">
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </body>
    </html>
  );
}
