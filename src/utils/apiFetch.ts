import { auth, waitForAnonymousAuth } from '../firebase';

/**
 * Wrapper fetch untuk seluruh endpoint internal /api/*
 * Otomatis menyertakan token Firebase Auth (Bearer) agar server dapat memverifikasi pemanggil.
 * Jika token kedaluwarsa (401), token diperbarui sekali dan permintaan diulang otomatis.
 */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const buildHeaders = async (forceRefresh: boolean): Promise<Headers> => {
    const headers = new Headers(init?.headers || {});
    if (!auth.currentUser) {
      await waitForAnonymousAuth(3000).catch(() => null);
    }
    const user = auth.currentUser;
    if (user) {
      try {
        const token = await user.getIdToken(forceRefresh);
        if (token) {
          headers.set('Authorization', `Bearer ${token}`);
        }
      } catch {
        // Biarkan server menolak secara aman jika token tidak tersedia
      }
    }
    return headers;
  };

  const firstHeaders = await buildHeaders(false);
  const response = await fetch(input, { ...init, headers: firstHeaders });

  if (response.status === 401 && auth.currentUser) {
    const retryHeaders = await buildHeaders(true);
    return fetch(input, { ...init, headers: retryHeaders });
  }

  return response;
}
