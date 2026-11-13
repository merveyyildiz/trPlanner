module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.js'],
  // pnpm nests packages under node_modules/.pnpm/<name>@<ver>/node_modules/<name>, so the
  // allow-list must tolerate that prefix or React Native's ESM sources are never transformed.
  transformIgnorePatterns: [
    'node_modules/(?!(?:\\.pnpm/[^/]+/node_modules/)?(?:(?:jest-)?react-native|react-native-.*|@react-native(?:-community)?|expo(?:nent)?|expo-.*|@expo(?:nent)?|@expo-google-fonts|react-navigation|@react-navigation|@gorhom|lucide-react-native|fractional-indexing|@trplanner))',
  ],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // packages/shared uses NodeNext-style `./x.js` specifiers that point at .ts sources.
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
};
