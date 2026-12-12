import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const baseClasses =
  'inline-flex items-center justify-center font-medium rounded-lg transition-all duration-150 focus-ring disabled:opacity-50 disabled:cursor-not-allowed select-none cursor-pointer';

const variantClasses = {
  primary:
    'bg-[#1D1D1D] text-white hover:bg-[#333333] active:bg-[#121212] shadow-xs border border-transparent font-medium',
  secondary:
    'bg-[#F1F0EC] text-[#1D1D1D] hover:bg-[#E5E5E5] border border-[#E5E5E5] font-medium',
  outline:
    'border border-[#E5E5E5] text-[#1D1D1D] hover:bg-[#F7F6F2] bg-white font-medium shadow-[0_1px_2px_rgba(29,29,29,0.03)]',
  ghost:
    'text-[#6B6B6B] hover:text-[#1D1D1D] hover:bg-[#F1F0EC] font-medium',
  danger:
    'bg-[#B94A48] text-white hover:bg-[#9E3D3B] shadow-xs border border-transparent font-medium',
};

const sizeClasses = {
  sm: 'px-3 py-1.5 text-xs gap-1.5',
  md: 'px-4 py-2 text-sm gap-2',
  lg: 'px-5 py-2.5 text-sm sm:text-base gap-2.5',
};

export function Button({
  variant = 'primary',
  size = 'md',
  isLoading,
  leftIcon,
  rightIcon,
  children,
  className = '',
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? (
        <svg className="animate-spin h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      ) : leftIcon}
      <span>{children}</span>
      {!isLoading && rightIcon}
    </button>
  );
}
