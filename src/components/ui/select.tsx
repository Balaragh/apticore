import { forwardRef, type SelectHTMLAttributes } from 'react';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  options: { value: string; label: string }[];
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, options, className = '', id, ...props }, ref) => {
    const selectId = id || label?.toLowerCase().replace(/\s+/g, '-');
    return (
      <div className="space-y-1.5">
        {label && (
          <label htmlFor={selectId} className="block text-xs font-medium text-[#1D1D1D]">
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          className={`w-full px-3.5 py-2 rounded-lg border bg-white text-xs sm:text-sm text-[#1D1D1D] transition-colors focus:outline-none focus:ring-2 focus:ring-[#1D1D1D]/15 focus:border-[#1D1D1D] ${
            error ? 'border-[#B94A48]' : 'border-[#E5E5E5]'
          } ${className}`}
          {...props}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {error && <p className="text-xs text-[#B94A48] font-medium">{error}</p>}
      </div>
    );
  }
);
Select.displayName = 'Select';
