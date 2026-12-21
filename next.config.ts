import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Blocking metadata for every user agent: <title> is always in <head>, in the first HTML and in every
  // RSC refresh (e.g. the cookie-setting requestOtp action on /sign-in). Streaming metadata let the
  // document briefly lose its title during that refresh (axe document-title, flaky CI 50664037712).
  htmlLimitedBots: /.*/,
  reactStrictMode: true,
  experimental: {
    // forbidden() renders src/app/forbidden.tsx with HTTP 403 (AC-11, plan step 12).
    authInterrupts: true,
  },
};

export default nextConfig;
