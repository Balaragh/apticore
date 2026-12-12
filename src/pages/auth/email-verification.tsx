import { useEffect, useState, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle, Clock, AlertTriangle, Loader2, ArrowRight } from 'lucide-react';
import { Logo } from '@/components/ui/logo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/auth-context';
import toast from 'react-hot-toast';

type VerificationState = 'verifying' | 'success' | 'expired' | 'used' | 'error' | 'delivery_failed' | 'pending';

export default function EmailVerificationPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const urlStatus = searchParams.get('status');

  const { verifyEmail, resendVerification, user } = useAuth();

  const [state, setState] = useState<VerificationState>(() => {
    if (token) return 'verifying';
    if (urlStatus === 'success') return 'success';
    if (urlStatus === 'delivery_failed') return 'delivery_failed';
    if (urlStatus === 'error') return 'error';
    return 'pending';
  });

  const [resendEmail, setResendEmail] = useState('');
  const [isResending, setIsResending] = useState(false);
  const [resendSent, setResendSent] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const attemptedToken = useRef<string | null>(null);

  useEffect(() => {
    if (!token || attemptedToken.current === token) return;
    attemptedToken.current = token;

    let isMounted = true;
    async function executeVerification() {
      try {
        setState('verifying');
        await verifyEmail(token!);
        if (isMounted) {
          setState('success');
          toast.success('Email verified successfully!');
        }
      } catch (err: any) {
        if (!isMounted) return;
        const msg = (err?.message || '').toLowerCase();
        if (msg.includes('expired')) {
          setState('expired');
        } else if (msg.includes('already used') || msg.includes('used')) {
          setState('used');
        } else {
          setState('error');
        }
        toast.error(err?.message || 'Verification failed');
      }
    }

    executeVerification();
    return () => {
      isMounted = false;
    };
  }, [token, verifyEmail]);

  const handleResend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const targetEmail = user?.email || resendEmail.trim();

    if (!targetEmail) {
      toast.error('Please enter your email address to resend verification.');
      return;
    }

    try {
      setIsResending(true);
      setResendError(null);
      setResendSent(false);
      await resendVerification(targetEmail);
      setResendSent(true);
      toast.success('Verification link accepted by email provider!');
    } catch (err: any) {
      const msg = err?.message || 'Failed to resend verification link';
      setResendError(msg);
      setResendSent(false);
      toast.error(msg);
    } finally {
      setIsResending(false);
    }
  };

  const renderContent = () => {
    switch (state) {
      case 'verifying':
        return {
          icon: <Loader2 size={36} className="text-[#1D1D1D] animate-spin" />,
          bg: 'bg-[#F1F0EC] border border-[#E5E5E5]',
          title: 'Verifying Email...',
          message: 'Connecting to AptiCore security server to validate your verification token...',
          actions: null,
        };

      case 'success':
        return {
          icon: <CheckCircle2 size={36} className="text-[#477A55]" />,
          bg: 'bg-[#EEF5F0] border border-[#477A55]/25',
          title: 'Email Verified Successfully',
          message: 'Your candidate account is fully verified. You can now access mock interviews, resume ATS scoring, and live AI simulations.',
          actions: (
            <Link to="/dashboard">
              <Button size="sm" className="px-5 py-2">
                Continue to Dashboard <ArrowRight size={14} className="ml-1 inline" />
              </Button>
            </Link>
          ),
        };

      case 'expired':
        return {
          icon: <Clock size={36} className="text-[#B98542]" />,
          bg: 'bg-[#FBF5EC] border border-[#B98542]/25',
          title: 'Verification Link Expired',
          message: 'This email verification link has expired (links are valid for 24 hours). Request a fresh link below.',
          actions: null,
        };

      case 'used':
        return {
          icon: <AlertTriangle size={36} className="text-[#6B6B6B]" />,
          bg: 'bg-[#F1F0EC] border border-[#E5E5E5]',
          title: 'Link Already Used',
          message: 'This email verification link has already been consumed. Your account may already be verified.',
          actions: (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
              <Link to="/login">
                <Button size="sm">
                  Sign In
                </Button>
              </Link>
              <Link to="/dashboard">
                <Button variant="outline" size="sm">
                  Go to Dashboard
                </Button>
              </Link>
            </div>
          ),
        };

      case 'error':
        return {
          icon: <XCircle size={36} className="text-[#B94A48]" />,
          bg: 'bg-[#FBF0F0] border border-[#B94A48]/25',
          title: 'Verification Failed',
          message: 'The verification token provided is invalid or corrupted. Please request a new verification email.',
          actions: null,
        };

      case 'delivery_failed':
        return {
          icon: <AlertTriangle size={36} className="text-[#B98542]" />,
          bg: 'bg-[#FBF5EC] border border-[#B98542]/25',
          title: 'Verification Email Not Delivered',
          message:
            'Your account was created, but the email provider did not accept the initial verification email. Retry sending below.',
          actions: null,
        };

      case 'pending':
      default:
        return {
          icon: <Clock size={36} className="text-[#B98542]" />,
          bg: 'bg-[#FBF5EC] border border-[#B98542]/25',
          title: 'Verify Your Email Address',
          message: user?.email
            ? `We sent a verification link to ${user.email}. Please check your inbox and click the link to activate your candidate profile.`
            : 'We sent a verification link to your registered email address. Please check your inbox and click the link to activate your candidate profile.',
          actions: null,
        };
    }
  };

  const content = renderContent();
  const showResendForm =
    state === 'pending' || state === 'delivery_failed' || state === 'expired' || state === 'error';

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7F6F2] px-4 font-sans text-[#1D1D1D]">
      <div className="w-full max-w-md text-center">
        <Link to="/" className="inline-block mb-8">
          <Logo size="lg" />
        </Link>

        <div className="bg-white rounded-2xl shadow-[0_1px_2px_rgba(29,29,29,0.04)] border border-[#E5E5E5] p-8 space-y-4">
          <div className={`w-16 h-16 rounded-full ${content.bg} flex items-center justify-center mx-auto mb-2`}>
            {content.icon}
          </div>
          <h1 className="font-serif text-xl font-medium text-[#1D1D1D]">{content.title}</h1>
          <p className="text-xs text-[#6B6B6B] leading-relaxed max-w-xs mx-auto">{content.message}</p>

          {content.actions && <div className="pt-3">{content.actions}</div>}

          {showResendForm && (
            <div className="pt-4 border-t border-[#E5E5E5] space-y-3">
              {resendError && (
                <div className="p-3 bg-[#FBF0F0] border border-[#B94A48]/25 rounded-xl text-xs text-[#B94A48]">
                  {resendError}
                </div>
              )}
              {resendSent ? (
                <div className="p-3 bg-[#EEF5F0] border border-[#477A55]/25 rounded-xl text-xs text-[#477A55]">
                  A fresh verification email has been dispatched. Please check your inbox (and spam folder).
                </div>
              ) : (
                <form onSubmit={handleResend} className="space-y-3">
                  {!user?.email && (
                    <Input
                      type="email"
                      placeholder="Enter your registered email address"
                      value={resendEmail}
                      onChange={(e) => setResendEmail(e.target.value)}
                    />
                  )}
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    isLoading={isResending}
                    className="w-full"
                  >
                    Resend Verification Email
                  </Button>
                </form>
              )}
              <p className="text-[11px] text-[#6B6B6B]">
                Didn't receive it? Check your spam folder or ensure the email address is correct.
              </p>
            </div>
          )}

          <div className="pt-2">
            <Link to="/login" className="text-xs text-[#1D1D1D] hover:underline font-medium">
              Return to Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
