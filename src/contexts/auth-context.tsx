import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import type { User, AuthState } from '@/types';
import { getApiUrl } from '@/lib/config';

interface AuthContextType extends AuthState {
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<{ verificationEmailSent?: boolean }>;
  logout: () => Promise<void>;
  forgotPassword: (email: string) => Promise<void>;
  resetPassword: (token: string, password: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateProfile: (data: Partial<User>) => Promise<void>;
  verifyEmail: (token: string) => Promise<void>;
  resendVerification: (email?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const AUTH_SERVER_UNREACHABLE_MSG =
  'Unable to connect to authentication server. Please check your network or server status.';

export async function authFetchJson(endpoint: string, options: RequestInit = {}, fallbackError = 'Request failed'): Promise<any> {
  let response: Response;
  try {
    response = await fetch(getApiUrl(endpoint), {
      credentials: 'include',
      ...options,
    });
  } catch {
    throw new Error(AUTH_SERVER_UNREACHABLE_MSG);
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    const serverMessage =
      data && typeof data === 'object'
        ? (data.error?.message || (typeof data.error === 'string' ? data.error : null) || data.message)
        : null;
    if (serverMessage) {
      throw new Error(serverMessage);
    }
    if (response.status >= 502 && response.status <= 504) {
      throw new Error(AUTH_SERVER_UNREACHABLE_MSG);
    }
    throw new Error(fallbackError);
  }

  if (!data || typeof data !== 'object') {
    throw new Error(
      'Received an invalid non-JSON response from authentication server. Verify VITE_API_BASE_URL points to your backend API.'
    );
  }

  return data;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isLoading: true,
    isAuthenticated: false,
  });

  // Check session on mount
  useEffect(() => {
    sessionStorage.removeItem('apticore_demo_session');
    checkSession();

    const handleUnauthorized = () => {
      setState({ user: null, isLoading: false, isAuthenticated: false });
    };
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, []);

  const checkSession = async () => {
    try {
      const response = await fetch(getApiUrl('/auth/me'), {
        credentials: 'include',
      });
      if (response.ok) {
        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const resData = await response.json();
          const user = resData.data || resData;
          setState({ user, isLoading: false, isAuthenticated: true });
          return;
        }
      }
      sessionStorage.removeItem('apticore_session_active');
      setState({ user: null, isLoading: false, isAuthenticated: false });
    } catch {
      sessionStorage.removeItem('apticore_session_active');
      setState({ user: null, isLoading: false, isAuthenticated: false });
    }
  };

  const login = useCallback(async (email: string, _password: string) => {
    const resData = await authFetchJson(
      '/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: _password }),
      },
      'Invalid email or password'
    );
    const user = resData.data || resData;
    sessionStorage.setItem('apticore_session_active', 'true');
    setState({ user, isLoading: false, isAuthenticated: true });
  }, []);

  const register = useCallback(async (name: string, email: string, _password: string) => {
    const resData = await authFetchJson(
      '/auth/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password: _password }),
      },
      'Registration failed'
    );
    const payload = resData.data || resData;
    const { verificationEmailSent, ...user } = payload;
    sessionStorage.setItem('apticore_session_active', 'true');
    setState({ user, isLoading: false, isAuthenticated: true });
    return { verificationEmailSent };
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch(getApiUrl('/auth/logout'), {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Ignore network errors on logout
    }
    sessionStorage.removeItem('apticore_demo_session');
    sessionStorage.removeItem('apticore_session_active');
    setState({ user: null, isLoading: false, isAuthenticated: false });
  }, []);

  const forgotPassword = useCallback(async (_email: string) => {
    await authFetchJson(
      '/auth/forgot-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: _email }),
      },
      'Failed to send reset email'
    );
  }, []);

  const resetPassword = useCallback(async (_token: string, _password: string) => {
    await authFetchJson(
      '/auth/reset-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: _token, password: _password }),
      },
      'Password reset failed'
    );
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    await authFetchJson(
      '/auth/change-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      },
      'Failed to change password'
    );
  }, []);

  const verifyEmail = useCallback(async (token: string) => {
    const data = await authFetchJson(
      '/auth/verify-email',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      },
      'Email verification failed'
    );

    if (data.data?.user) {
      setState((prev) => ({
        ...prev,
        user: data.data.user,
        isAuthenticated: true,
      }));
    } else {
      await checkSession();
    }
  }, []);

  const resendVerification = useCallback(async (email?: string) => {
    await authFetchJson(
      '/auth/resend-verification',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      },
      'Failed to resend verification email'
    );
  }, []);

  const updateProfile = useCallback(async (data: Partial<User>) => {
    const resData = await authFetchJson(
      '/auth/profile',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      },
      'Failed to update profile'
    );
    const user = resData.data || resData;
    setState((prev) => ({ ...prev, user }));
  }, []);

  return (
    <AuthContext.Provider
      value={{
        ...state,
        login,
        register,
        logout,
        forgotPassword,
        resetPassword,
        changePassword,
        updateProfile,
        verifyEmail,
        resendVerification,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
