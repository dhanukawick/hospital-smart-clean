/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@evs/shared"],
  // onnxruntime-web ships WASM/ESM assets used only on the client
  serverExternalPackages: ["onnxruntime-web"],
  // Next.js 16 defaults to Turbopack; empty config acknowledges custom webpack below.
  turbopack: {},
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      // Prefer the web build; avoid node bindings in the browser bundle
      "onnxruntime-node": false,
    };
    return config;
  },
};

module.exports = nextConfig;
