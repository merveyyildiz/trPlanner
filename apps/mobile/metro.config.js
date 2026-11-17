const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Watch the monorepo root so Metro can resolve workspace packages
config.watchFolders = [monorepoRoot];

// Resolve packages from both the app and the monorepo root
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

// packages/shared uses ESM-style .js extensions in imports (e.g. './constants.js')
// but ships raw .ts source. Metro needs to resolve .js → .ts for these.
config.resolver.unstable_enablePackageExports = true;
config.resolver.sourceExts = [...(config.resolver.sourceExts || []), 'mjs'];
config.resolver.assetExts = [...(config.resolver.assetExts || []), 'wasm'];
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // Rewrite .js imports inside packages/shared to .ts
  if (
    moduleName.endsWith('.js') &&
    context.originModulePath.includes('packages' + path.sep + 'shared')
  ) {
    const tsName = moduleName.replace(/\.js$/, '.ts');
    return context.resolveRequest(context, tsName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

// expo-sqlite on web requires SharedArrayBuffer, which needs these headers.
config.server = {
  ...config.server,
  enhanceMiddleware: (middleware) => {
    return (req, res, next) => {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      middleware(req, res, next);
    };
  },
};

module.exports = config;
