import Link from "next/link";

export default function NotFound() {
  return (
    <section className="space-y-3 py-16 text-center">
      <p className="text-sm font-medium uppercase tracking-widest text-neutral-400">404</p>
      <h1 className="text-2xl font-semibold">This page does not exist</h1>
      <p className="text-sm text-neutral-600">
        Check the address for typos, or go back to the agent console.
      </p>
      <Link
        href="/"
        className="inline-block rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white"
      >
        Back to the console
      </Link>
    </section>
  );
}
