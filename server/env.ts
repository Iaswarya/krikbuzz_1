/**
 * Centralized server-side environment configuration.
 * Never import this module in client-side code.
 */

function readOptional(name: string): string {
  const raw = process.env[name];
  return typeof raw === 'string' ? raw.trim() : '';
}

export function getPort(defaultPort = 3000): number {
  const raw = readOptional('PORT');
  if (!raw) return defaultPort;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : defaultPort;
}

export function getNodeEnv(): string {
  return readOptional('NODE_ENV') || 'development';
}

export function isProduction(): boolean {
  return getNodeEnv() === 'production';
}

export function getAdminPasscode(): string {
  return readOptional('ADMIN_PASSCODE');
}

export function getGeminiApiKey(): string {
  return readOptional('GEMINI_API_KEY');
}

export function getDatabaseUrl(): string {
  return readOptional('DATABASE_URL');
}

export function getJwtSecret(): string {
  return readOptional('JWT_SECRET');
}
