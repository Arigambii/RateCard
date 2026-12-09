import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';


// ratecard-generated-artifacts
const generatedArtifactIgnores = {
  ignores: [
    "**/.open-next/**",
    "**/.wrangler/**",
    "**/.next/**",
    "**/out/**",
    "**/dist/**",
    "**/node_modules/**",
    "**/next-env.d.ts",
  ],
};

const baseConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
  ]),
]);

const eslintConfig = [
  generatedArtifactIgnores,
  ...baseConfig,
];

export default eslintConfig;
