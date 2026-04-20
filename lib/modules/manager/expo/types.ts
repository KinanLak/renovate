import type { NpmManagerData } from '../npm/types.ts';

export interface ExpoManagerData extends NpmManagerData {
  expoVersion?: string | null;
  sdkVersion?: string | null;
  packageManager?: 'npm' | 'yarn' | 'pnpm' | 'bun';
}
