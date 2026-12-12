import { forwardRef, type InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, className = '', id, ...props }, ref) => {
    const inputId = id || label?.toLowerCase().replace(/\s+/g, '-');
    return (
      <div className="space-y-1.5">
        {label && (
          <label htmlFor={inputId} className="block text-xs font-medium text-[#1D1D1D]">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`w-full px-3.5 py-2 rounded-lg border bg-white text-xs sm:text-sm text-[#1D1D1D] placeholder:text-[#929292] transition-colors focus:outline-none focus:ring-2 focus:ring-[#1D1D1D]/15 focus:border-[#1D1D1D] ${
            error
              ? 'border-[#B94A48]'
              : 'border-[#E5E5E5]'
          } ${className}`}
          {...props}
        />
        {error && <p className="text-xs text-[#B94A48] font-medium">{error}</p>}
        {hint && !error && <p className="text-xs text-[#6B6B6B]">{hint}</p>}
      </div>
    );
  }
);
Input.displayName = 'Input';
