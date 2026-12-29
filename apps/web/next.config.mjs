// Set BALLPARK_BASE_PATH when the app is served from a sub-path, for example
// "/software/ballpark". Leave it unset to serve from the root of a host.
const basePath = process.env.BALLPARK_BASE_PATH ?? "";

const securityHeaders = {
  // Next and the theme script are inline, so 'unsafe-inline' has to stay for scripts.
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "browsing-topics=(), camera=(), geolocation=(), microphone=(), payment=(), usb=()",
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The engine is plain TypeScript source in the workspace; Next compiles it.
  transpilePackages: ["@ballpark/engine", "@ballpark/excel"],
  reactStrictMode: true,
  // unzipper (through exceljs) can read from S3 with a package nobody here installs or needs.
  webpack: (config) => {
    config.resolve.alias["@aws-sdk/client-s3"] = false;
    return config;
  },
  // The app has no server code, so it can be exported as plain static files.
  // A static export cannot set headers; its host has to. `next dev` needs eval, which the policy blocks.
  ...(process.env.BALLPARK_STATIC === "1"
    ? { output: "export", trailingSlash: true }
    : process.env.NODE_ENV === "production"
      ? {
          headers: async () => [
            { source: "/:path*", headers: Object.entries(securityHeaders).map(([key, value]) => ({ key, value })) },
          ],
        }
      : {}),
  ...(basePath ? { basePath } : {}),
};
export default nextConfig;
