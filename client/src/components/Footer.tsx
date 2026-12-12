import {
  navigateTo,
  shouldHandleClientNavigation,
} from "../services/navigation";

export default function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-slate-100">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-7 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div>
          <a
            href="#top"
            className="br-link font-bold tracking-tight text-slate-900"
          >
            BriefReady
          </a>
          <p className="mt-1 text-sm text-slate-500">
            Turn informal requests into clearer project requirements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <a
            href="/privacy"
            onClick={(event) => {
              if (!shouldHandleClientNavigation(event)) {
                return;
              }
              event.preventDefault();
              navigateTo("/privacy");
            }}
            className="br-link text-sm"
          >
            Privacy Notice
          </a>
          <p className="text-xs text-slate-500">
            &copy; {new Date().getFullYear()} BriefReady
          </p>
        </div>
      </div>
    </footer>
  );
}
