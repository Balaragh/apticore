interface BadgeProps {
  children: React.ReactNode;
  variant?: 'default' | 'neutral' | 'success' | 'warning' | 'error' | 'accent';
  size?: 'sm' | 'md';
  className?: string;
}

const variantClasses = {
  default: 'bg-[#F1F0EC] text-[#1D1D1D] border border-[#E5E5E5]',
  neutral: 'bg-[#F1F0EC] text-[#6B6B6B] border border-[#E5E5E5]',
  success: 'bg-[#EEF5F0] text-[#477A55] border border-[#C8DFCE]',
  warning: 'bg-[#FBF5EC] text-[#B98542] border border-[#EAD5B3]',
  error:   'bg-[#FBF0F0] text-[#B94A48] border border-[#E8C5C4]',
  accent:  'bg-[#F5F6F1] text-[#1D1D1D] border border-[#A5AD91]/50',
};

const sizeClasses = {
  sm: 'px-2 py-0.5 text-[11px] font-medium',
  md: 'px-2.5 py-1 text-xs font-semibold',
};

export function Badge({ children, variant = 'default', size = 'sm', className = '' }: BadgeProps) {
  return (
    <span className={`inline-flex items-center font-medium rounded-md ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}>
      {children}
    </span>
  );
}
