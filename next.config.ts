import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/usuarios",
        destination: "/settings/usuarios",
        permanent: true,
      },
      {
        source: "/usuarios/:path*",
        destination: "/settings/usuarios",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
