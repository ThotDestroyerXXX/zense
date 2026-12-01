import type { Metadata } from "next";
import Link from "next/link";
import { provenance } from "@/content/provenance";
import { copy, credit, hasCredit } from "@/content/site";

export const metadata: Metadata = {
  title: "Credits — Zense",
  description: "How Zense was made, and the work it is made with.",
};

/** The credits (formerly the closing footer): what Zense is, how it was made, and attribution. */
export default function CreditsPage() {
  return (
    <main className="min-h-svh bg-ink-deep px-5 pb-16 pt-24 text-petal sm:px-8 md:px-10 md:pt-32">
      <div className="mx-auto max-w-3xl">
        <p lang="ja" aria-hidden="true" className="font-jp text-[3rem] leading-none text-sakura/80">
          禅
        </p>
        <h1 className="mt-8 font-display text-[clamp(2rem,4vw,3.2rem)] font-light leading-[1.05]">Credits</h1>
        <p className="mt-6 max-w-[38ch] font-display text-[clamp(1.25rem,2.2vw,1.6rem)] font-light leading-snug text-petal/90">
          {copy.coda.statement}
        </p>
        <p className="mt-6 max-w-[60ch] text-[0.9375rem] leading-relaxed text-petal/70">{copy.coda.built}</p>
        {hasCredit ? (
          <p className="mt-6 text-[0.9375rem]">
            <a href={credit.url} target="_blank" rel="noopener" className="underline decoration-petal/30 underline-offset-4 hover:decoration-sakura">
              Concept &amp; 3D by {credit.name}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </p>
        ) : null}

        <h2 className="mt-14 font-mono text-[0.6875rem] uppercase tracking-[0.22em] text-petal/55">Made with</h2>
        <dl className="mt-5 divide-y divide-petal/10 border-y border-petal/10">
          {provenance.map((p) => (
            <div key={p.asset} className="grid gap-1 py-4 text-[0.875rem] leading-relaxed md:grid-cols-[1fr_1.4fr] md:gap-6">
              <dt className="text-petal/85">{p.asset}</dt>
              <dd className="text-petal/60">
                {p.source}
                <span className="block text-petal/45">{p.licence}</span>
              </dd>
            </div>
          ))}
        </dl>

        <p className="mt-12 font-mono text-[0.6875rem] uppercase tracking-[0.2em] text-petal/55">
          <Link href="/" className="rounded-full py-1.5 transition-colors duration-300 hover:text-petal">
            ← Back to the island
          </Link>
        </p>
      </div>
    </main>
  );
}
