import type { NextConfig } from 'next';

const database = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const development = process.env.NODE_ENV === 'development';

/** What the page may load and where it may send data: only PPMS itself and its own database. */
const contentPolicy = [
  "default-src 'self'",
  // Next.js starts the page with small scripts inside it, so 'unsafe-inline' is needed. Other websites' scripts stay blocked.
  `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  `connect-src 'self' ${database}${development ? ' ws:' : ''}`.trim(),
  // Stops other websites from showing PPMS inside a hidden frame.
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: contentPolicy },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
