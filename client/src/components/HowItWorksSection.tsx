import {
  ClipboardPaste,
  ListChecks,
  SearchCheck,
} from "lucide-react";

const steps = [
  {
    number: "01",
    icon: ClipboardPaste,
    title: "Paste the Request",
    description: "Start with an informal client message, in their own words.",
  },
  {
    number: "02",
    icon: SearchCheck,
    title: "Analyse Requirements",
    description:
      "Identify confirmed details, unclear statements, missing information, and unsupported assumptions.",
  },
  {
    number: "03",
    icon: ListChecks,
    title: "Review the Outputs",
    description:
      "Prepare a project brief, deliverables checklist, and clarification questions.",
  },
];

export default function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="scroll-mt-6 border-t border-slate-200 bg-transparent"
    >
      <div className="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
        <div className="max-w-2xl">
          <p className="br-eyebrow">
            A simple workflow
          </p>
          <h2
            id="how-it-works-heading"
            className="br-section-title mt-2 text-2xl sm:text-3xl"
          >
            From a loose request to a shared understanding.
          </h2>
        </div>
        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          {steps.map(({ number, icon: Icon, title, description }) => (
            <li
              key={number}
              className="br-card p-5 sm:p-6"
            >
              <div className="flex items-center justify-between">
                <span className="flex size-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold tabular-nums text-slate-600">
                  {number}
                </span>
              </div>
              <h3 className="mt-5 font-semibold text-slate-950">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                {description}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
