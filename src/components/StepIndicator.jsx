import { Check } from "lucide-react";

export default function StepIndicator({ steps, currentStep }) {
  return (
    <nav className="stepper" aria-label="Order progress">
      {steps.map((label, idx) => {
        const stepNum = idx + 1;
        const isDone = stepNum < currentStep;
        const isActive = stepNum === currentStep;
        return (
          <div key={label} className="stepper-item">
            <div className={`stepper-circle ${isDone ? "done" : isActive ? "active" : ""}`}>
              {isDone ? <Check size={14} /> : stepNum}
            </div>
            <span className={`stepper-label ${isActive ? "active" : isDone ? "done" : ""}`}>
              {label}
            </span>
            {idx < steps.length - 1 && (
              <div className={`stepper-line ${isDone ? "done" : ""}`} />
            )}
          </div>
        );
      })}
    </nav>
  );
}
