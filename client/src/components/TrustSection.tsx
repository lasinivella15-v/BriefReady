import { ShieldCheck } from "lucide-react";

export default function TrustSection() {
  return (
    <section aria-labelledby="trust-heading" className="bg-transparent">
      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <div className="flex gap-4 rounded-2xl border border-indigo-100 bg-indigo-50 p-5 sm:items-center sm:px-7 sm:py-6">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-indigo-700 shadow-sm">
            <ShieldCheck size={21} aria-hidden="true" />
          </span>
          <div>
            <h2 id="trust-heading" className="font-semibold text-slate-950">
              You stay in control.
            </h2>
            <p className="mt-1 text-sm leading-6 text-slate-700">
              BriefReady supports human decision-making. AI-generated
              requirements can be reviewed and corrected before they are used
              for project planning.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
