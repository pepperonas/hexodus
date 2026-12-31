/** The content security policy; nginx sends the same string (deploy/hexodus.celox.io.conf, a test keeps them equal). */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  // Safari before 15.4 does not count wss:// as 'self'
  "connect-src 'self' wss://hexodus.celox.io",
  "manifest-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')
