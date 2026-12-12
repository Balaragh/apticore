import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  hover?: boolean;
  onClick?: (e?: any) => void;
}

const paddingClasses = {
  none: '',
  sm: 'p-3.5 sm:p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export function Card({ children, className = '', padding = 'md', hover = false, onClick }: CardProps) {
  return (
    <div
      onClick={onClick}
      className={`bg-white border border-[#E5E5E5] rounded-xl shadow-[0_1px_2px_rgba(29,29,29,0.04)] ${paddingClasses[padding]} ${
        hover || onClick ? 'hover:shadow-[0_6px_18px_-4px_rgba(29,29,29,0.07)] hover:border-[#D4D4D4] transition-all duration-150' : ''
      } ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

export function CardHeader({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex items-center justify-between mb-4 ${className}`}>
      {children}
    </div>
  );
}

export function CardTitle({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <h3 className={`font-serif text-base sm:text-lg font-medium text-[#1D1D1D] tracking-tight ${className}`}>
      {children}
    </h3>
  );
}
