import { estimatePasswordStrength } from "../utils/passwordStrength";

export default function PasswordStrengthIndicator({
  password,
  id,
}: {
  password: string;
  id: string;
}) {
  const strength = estimatePasswordStrength(password);
  const colors = [
    "bg-slate-200",
    "bg-rose-500",
    "bg-amber-500",
    "bg-emerald-500",
  ];
  const textColors = [
    "text-slate-500",
    "text-rose-700",
    "text-amber-700",
    "text-emerald-700",
  ];

  return (
    <div className="mt-2 flex items-center gap-3">
      <div
        role="meter"
        aria-label="Password strength estimate"
        aria-valuemin={0}
        aria-valuemax={3}
        aria-valuenow={strength.score}
        aria-valuetext={strength.label}
        className="flex min-w-0 flex-1 gap-1"
      >
        {[1, 2, 3].map((level) => (
          <span
            key={level}
            aria-hidden="true"
            className={`h-1.5 flex-1 rounded-full ${
              level <= strength.score
                ? colors[strength.score]
                : colors[0]
            }`}
          />
        ))}
      </div>
      <span
        aria-hidden="true"
        className={`text-xs font-semibold ${textColors[strength.score]}`}
      >
        {strength.label}
      </span>
      <span
        id={id}
        role="status"
        aria-live="polite"
        className="sr-only"
      >
        Password strength: {strength.label}
      </span>
    </div>
  );
}
