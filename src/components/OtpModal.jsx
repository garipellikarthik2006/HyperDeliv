import { useEffect, useRef, useState } from "react";
import { ShieldCheck, X } from "lucide-react";

export default function OtpModal({ isOpen, orderCode, onClose, onVerify }) {
  const [digits, setDigits] = useState(["", "", "", ""]);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const refs = [useRef(null), useRef(null), useRef(null), useRef(null)];

  useEffect(() => {
    if (isOpen) {
      setDigits(["", "", "", ""]);
      setError("");
      setTimeout(() => refs[0].current?.focus(), 60);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleChange = (index, value) => {
    if (value && !/^\d$/.test(value)) return;
    const next = [...digits];
    next[index] = value;
    setDigits(next);
    setError("");
    if (value && index < 3) refs[index + 1].current?.focus();
  };

  const handleKeyDown = (index, e) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      refs[index - 1].current?.focus();
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const code = digits.join("");
    if (code.length !== 4) {
      setError("Please enter all 4 digits.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onVerify(code);
      onClose();
    } catch (err) {
      setError(err.message || "Invalid OTP");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="row-between" style={{ marginBottom: "0.75rem" }}>
          <div className="row">
            <span className="kpi-icon kpi-icon-orange" style={{ width: 38, height: 38 }}>
              <ShieldCheck size={20} />
            </span>
            <div>
              <h3>Verify Delivery OTP</h3>
              <p className="text-xs text-muted mono">{orderCode}</p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <p className="text-sm text-secondary">
          Ask the customer for their 4-digit delivery OTP to confirm handover and mark this order delivered.
        </p>

        <form onSubmit={handleSubmit}>
          <div className="otp-inputs">
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={refs[index]}
                className="otp-digit"
                type="text"
                inputMode="numeric"
                maxLength={1}
                value={digit}
                onChange={(e) => handleChange(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                aria-label={`OTP digit ${index + 1}`}
              />
            ))}
          </div>

          {error && (
            <div className="alert alert-error" style={{ marginBottom: "1rem" }}>
              {error}
            </div>
          )}

          <div className="row">
            <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              style={{ flex: 1 }}
              disabled={submitting || digits.join("").length !== 4}
            >
              {submitting ? "Verifying..." : "Confirm Delivery"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
