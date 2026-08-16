/** @type {import('next').NextConfig} */
const nextConfig = {
  // The frontend no longer talks to Postgres directly — all data access goes
  // through the Railway backend over HTTP, so no server-external packages are
  // needed here.
  reactStrictMode: true,
};

export default nextConfig;
