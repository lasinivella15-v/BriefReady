import {
  ArrowRight,
  Check,
  ClipboardList,
  FileText,
  Sparkles,
} from "lucide-react";
import BriefReadyMark from "../components/BriefReadyMark";
import { navigateTo, shouldHandleClientNavigation } from "../services/navigation";

interface WelcomePageProps {
  isAuthenticated?: boolean;
}

const transformationSteps = [
  {
    label: "Your idea",
    description: "A quick note, voice memo, or client request",
    icon: FileText,
  },
  {
    label: "Clear requirements",
    description: "Organized, reviewable project needs",
    icon: ClipboardList,
  },
  {
    label: "Ready to build",
    description: "A brief your team can confidently act on",
    icon: Check,
  },
];

export default function WelcomePage({
  isAuthenticated = false,
}: WelcomePageProps) {
  const destination = isAuthenticated ? "/" : "/login";
  const actionLabel = isAuthenticated
    ? "Continue to Dashboard"
    : "Click Here to Enter BriefReady";

  return (
    <section className="br-welcome-page">
      <div className="br-page-shell">
        <section
          className="br-welcome-hero"
          aria-labelledby="welcome-heading"
        >
          <div className="br-welcome-copy">
            <p className="br-welcome-kicker">
              <span className="br-welcome-mark">
                <BriefReadyMark />
              </span>
              Ideas in. Clarity out.
            </p>
            <h1 id="welcome-heading" className="br-welcome-title">
              Hey, Welcome to BriefReady! 👋
            </h1>
            <p className="br-welcome-caption">
              Turn your ideas into clear requirements. Transform your project
              ideas into structured briefs, actionable requirements, and clear
              deliverables — all in one place.
            </p>
            <div className="br-welcome-actions">
              <a
                href={destination}
                onClick={(event) => {
                  if (!shouldHandleClientNavigation(event)) {
                    return;
                  }
                  event.preventDefault();
                  navigateTo(destination);
                }}
                className="br-btn br-btn-primary br-btn-lg br-welcome-cta"
              >
                {actionLabel}
                <ArrowRight size={18} aria-hidden="true" />
              </a>
              <p className="br-welcome-note">
                <Sparkles size={15} aria-hidden="true" />
                A clearer starting point for every project.
              </p>
            </div>
          </div>

          <div
            className="br-welcome-visual"
            aria-label="How BriefReady turns project ideas into clear deliverables"
          >
            <div className="br-welcome-visual-glow" aria-hidden="true" />
            <div className="br-welcome-visual-heading">
              <span className="br-welcome-visual-dot" aria-hidden="true" />
              From first thought to ready brief
            </div>
            <ol className="br-welcome-steps">
              {transformationSteps.map((step, index) => {
                const Icon = step.icon;
                return (
                  <li className="br-welcome-step" key={step.label}>
                    <span className={`br-welcome-step-icon step-${index + 1}`}>
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <span className="br-welcome-step-copy">
                      <span className="br-welcome-step-label">{step.label}</span>
                      <span className="br-welcome-step-description">
                        {step.description}
                      </span>
                    </span>
                    {index < transformationSteps.length - 1 && (
                      <span
                        className="br-welcome-step-connector"
                        aria-hidden="true"
                      />
                    )}
                  </li>
                );
              })}
            </ol>
            <p className="br-welcome-visual-footer">
              Your project, with a little more clarity.
            </p>
          </div>
        </section>

        <p className="br-welcome-footnote">
          Made for the moment when a great idea needs a clear next step.
        </p>
      </div>
    </section>
  );
}
