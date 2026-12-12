import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Countersign",
  description: "An agent that shops for you, but cannot spend your money without your signature.",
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
          <div className="mx-auto flex max-w-3xl items-center gap-6 px-6 py-3">
            <span className="font-semibold tracking-tight">Countersign</span>
            <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">
              server-enforced policy
            </span>
            <nav className="flex gap-4 text-sm text-neutral-600">
              {nav.map((n) => (
                <Link key={n.href} href={n.href} className="hover:text-neutral-900">
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-3xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
