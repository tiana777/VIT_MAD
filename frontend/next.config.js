/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Dossier de build séparé pour une instance de test (base dev) en parallèle : NEXT_DIST_DIR=.next-test
  distDir: process.env.NEXT_DIST_DIR || ".next",
  webpack: (config, { dev }) => {
    if (dev) {
      // Désactive le cache disque Webpack pour éviter l'erreur ZlibBase sous Node 24
      config.cache = false;
    }
    return config;
  },
};

module.exports = nextConfig;
