const VERIFY_TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

// Confirms a Supabase access token with the Auth server and requires the trusted
// `app_metadata.role = "admin"` claim (users cannot edit app_metadata).
class SupabaseAdminVerifier {
  constructor({ url, publishableKey, fetchImpl = fetch, now = Date.now }) {
    this.endpoint = url ? new URL('/auth/v1/user', url).href : null;
    this.publishableKey = publishableKey;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.cache = new Map();
  }

  get enabled() {
    return this.endpoint != null && Boolean(this.publishableKey);
  }

  async isAdmin(accessToken) {
    if (!this.enabled || !accessToken) return false;
    const cached = this.cache.get(accessToken);
    if (cached && cached.expiresAt > this.now()) return cached.admin;
    this.cache.delete(accessToken);

    let admin = false;
    try {
      const response = await this.fetchImpl(this.endpoint, {
        headers: { Authorization: `Bearer ${accessToken}`, apikey: this.publishableKey },
        signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      });
      if (response.status !== 200) return false;
      const user = await response.json();
      admin = user?.app_metadata?.role === 'admin';
    } catch {
      return false;
    }

    if (this.cache.size >= MAX_CACHE_ENTRIES) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(accessToken, { admin, expiresAt: this.now() + CACHE_TTL_MS });
    return admin;
  }
}

module.exports = { SupabaseAdminVerifier };
