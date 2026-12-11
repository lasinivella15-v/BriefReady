import { ArrowDown, ArrowRight, ClipboardList } from "lucide-react";

export default function HeroSection() {
  return (
    <section id="top" className="bg-transparent">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16 lg:py-24">
        <div>
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-indigo-100 bg-indigo-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-700">
            <ClipboardList size={14} aria-hidden="true" />
            Project requirements, made clearer
          </p>
          <h1 className="max-w-3xl text-4xl font-bold leading-[1.12] tracking-tight text-slate-950 sm:text-5xl lg:text-[3.5rem]">
            Turn vague project requests into clear requirements.
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
            Understand what your client really needs. Identify missing details,
            uncover assumptions, and prepare a structured project brief before
            development begins.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-4">
            <a
              href="#request-input"
              className="br-btn br-btn-primary br-btn-lg"
            >
              Start with a request
              <ArrowDown size={16} aria-hidden="true" />
            </a>
            <a
              href="#how-it-works"
              className="br-link inline-flex min-h-11 items-center gap-2 px-2 text-sm font-semibold text-slate-600"
            >
              See how it works
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="br-card-panel bg-slate-50 p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-indigo-700">
                Designed for clarity
              </p>
              <h2 className="br-section-title mt-2">
                One request. Three useful outputs.
              </h2>
            </div>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-indigo-700 shadow-sm">
              <ClipboardList size={20} aria-hidden="true" />
            </span>
          </div>
          <OutputList />
          <p className="mt-5 border-t border-slate-200 pt-4 text-xs leading-5 text-slate-500">
            The analysis workflow is not connected yet. These are the outputs
            BriefReady is designed to help you prepare.
          </p>
        </div>
      </div>
    </section>
  );
}

function OutputList() {
  const outputs = [
    {
      number: "01",
      title: "Structured Project Brief",
      detail: "Goals, scope, and key context",
    },
    {
      number: "02",
      title: "Deliverables Checklist",
      detail: "A clear view of what needs to be built",
    },
    {
      number: "03",
      title: "Clarification Questions",
      detail: "Prioritised questions for your client",
    },
  ];

  return (
    <ol className="mt-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
      {outputs.map((output) => (
        <li
          key={output.number}
          className="br-card flex gap-3 p-3.5 shadow-none sm:flex-col sm:gap-2.5 lg:flex-row lg:items-center lg:gap-3"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-xs font-bold tabular-nums text-indigo-700">
            {output.number}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-900">
              {output.title}
            </span>
            <span className="mt-0.5 block text-xs leading-5 text-slate-500">
              {output.detail}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
