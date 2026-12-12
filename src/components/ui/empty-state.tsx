import type { ReactNode } from 'react';
import { FileQuestion, AlertCircle, Inbox } from 'lucide-react';
import { Button } from './button';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: { label: string; onClick: () => void };
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center font-sans text-[#1D1D1D]">
      <div className="w-16 h-16 rounded-2xl bg-[#F7F6F2] border border-[#E5E5E5] flex items-center justify-center mb-4">
        {icon || <Inbox size={26} className="text-[#6B6B6B]" />}
      </div>
      <h3 className="font-serif text-lg font-medium text-[#1D1D1D] mb-1">{title}</h3>
      <p className="text-xs text-[#6B6B6B] max-w-md mb-5 leading-relaxed">{description}</p>
      {action && (
        <Button size="sm" onClick={action.onClick} className="text-xs">
          {action.label}
        </Button>
      )}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({ title = 'Something went wrong', message, onRetry }: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center font-sans text-[#1D1D1D]">
      <div className="w-16 h-16 rounded-2xl bg-[#FBF0F0] border border-[#E8C5C4] flex items-center justify-center mb-4">
        <AlertCircle size={26} className="text-[#B94A48]" />
      </div>
      <h3 className="font-serif text-lg font-medium text-[#1D1D1D] mb-1">{title}</h3>
      <p className="text-xs text-[#6B6B6B] max-w-md mb-5 leading-relaxed">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="text-xs">
          Try Again
        </Button>
      )}
    </div>
  );
}

export function NotFoundState() {
  return (
    <EmptyState
      icon={<FileQuestion size={28} className="text-[#6B6B6B]" />}
      title="Page Not Found"
      description="The page you're looking for doesn't exist or has been moved."
    />
  );
}
