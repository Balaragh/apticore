import { Link } from 'react-router-dom';
import { Home, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/ui/logo';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[#F7F6F2] flex flex-col items-center justify-center p-4 text-center font-sans text-[#1D1D1D]">
      <Logo size="lg" />
      <h1 className="mt-8 font-serif text-7xl font-medium text-[#1D1D1D]">404</h1>
      <h2 className="mt-2 font-serif text-2xl font-medium text-[#1D1D1D]">Page Not Found</h2>
      <p className="mt-2 text-xs text-[#6B6B6B] max-w-sm">
        The requested URL was not found on the platform or has been relocated to another workspace.
      </p>

      <div className="mt-6 flex items-center gap-3">
        <Link to="/">
          <Button variant="outline" size="sm" leftIcon={<ArrowLeft size={15} />}>
            Back to Home
          </Button>
        </Link>
        <Link to="/dashboard">
          <Button size="sm" leftIcon={<Home size={15} />}>
            Go to Dashboard
          </Button>
        </Link>
      </div>
    </div>
  );
}
