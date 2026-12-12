import { API_BASE_URL } from './config';

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  params?: Record<string, string | number | boolean | undefined | null>;
}

export class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private resolveUrl(endpoint: string, params?: Record<string, string | number | boolean | undefined | null>): string {
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    let fullUrl = `${this.baseUrl}${cleanEndpoint}`;

    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null) {
          searchParams.append(key, String(val));
        }
      });
      const queryString = searchParams.toString();
      if (queryString) {
        fullUrl += (fullUrl.includes('?') ? '&' : '?') + queryString;
      }
    }

    return fullUrl;
  }

  private async request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const { body, headers, params, ...rest } = options;

    const config: RequestInit = {
      credentials: 'include', // Send cookies for session-based auth
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      ...rest,
    };

    if (body) {
      config.body = JSON.stringify(body);
    }

    const response = await fetch(this.resolveUrl(endpoint, params), config);

    if (response.status === 401) {
      // Session expired or not authenticated
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
      throw new ApiError('Session expired. Please log in again.', 401);
    }

    if (response.status === 403) {
      const errorData = await response.json().catch(() => ({}));
      const message =
        errorData.error?.message ||
        (typeof errorData.error === 'string' ? errorData.error : null) ||
        errorData.message ||
        'You do not have permission to perform this action.';
      throw new ApiError(message, 403);
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const message =
        errorData.error?.message ||
        (typeof errorData.error === 'string' ? errorData.error : null) ||
        errorData.message ||
        `Request failed with status ${response.status}`;
      throw new ApiError(message, response.status);
    }

    // Handle 204 No Content
    if (response.status === 204) {
      return undefined as T;
    }

    const resData = await response.json();
    return (resData && typeof resData === 'object' && 'data' in resData && resData.data !== undefined)
      ? resData.data
      : resData;
  }

  get<T>(endpoint: string, options?: RequestOptions) {
    return this.request<T>(endpoint, { ...options, method: 'GET' });
  }

  post<T>(endpoint: string, body?: unknown, options?: RequestOptions) {
    return this.request<T>(endpoint, { ...options, method: 'POST', body });
  }

  put<T>(endpoint: string, body?: unknown, options?: RequestOptions) {
    return this.request<T>(endpoint, { ...options, method: 'PUT', body });
  }

  patch<T>(endpoint: string, body?: unknown, options?: RequestOptions) {
    return this.request<T>(endpoint, { ...options, method: 'PATCH', body });
  }

  delete<T>(endpoint: string, options?: RequestOptions) {
    return this.request<T>(endpoint, { ...options, method: 'DELETE' });
  }

  async upload<T>(endpoint: string, formData: FormData): Promise<T> {
    const response = await fetch(this.resolveUrl(endpoint), {
      method: 'POST',
      credentials: 'include',
      body: formData,
      // Don't set Content-Type — browser sets multipart boundary
    });

    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
      throw new ApiError('Session expired. Please log in again.', 401);
    }

    if (response.status === 403) {
      const errorData = await response.json().catch(() => ({}));
      const message =
        errorData.error?.message ||
        (typeof errorData.error === 'string' ? errorData.error : null) ||
        errorData.message ||
        'You do not have permission to perform this action.';
      throw new ApiError(message, 403);
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const message =
        errorData.error?.message ||
        (typeof errorData.error === 'string' ? errorData.error : null) ||
        errorData.message ||
        'Upload failed';
      throw new ApiError(message, response.status);
    }

    const resData = await response.json();
    return (resData && typeof resData === 'object' && 'data' in resData && resData.data !== undefined)
      ? resData.data
      : resData;
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export const apiClient = new ApiClient(API_BASE_URL);
