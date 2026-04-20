import { logger } from '../../../logger/index.ts';
import { getSiblingFileName, readLocalFile } from '../../../util/fs/index.ts';
import { extractPackageJson } from '../npm/extract/common/package-file.ts';
import type { NpmPackage } from '../npm/extract/types.ts';
import type {
  ExtractConfig,
  PackageDependency,
  PackageFile,
} from '../types.ts';
import {
  type BundledNativeModules,
  fetchBundledNativeModules,
  getSdkVersion,
} from './bundled-modules.ts';
import type { ExpoManagerData } from './types.ts';

function getExpoVersion(packageJson: NpmPackage): string | null {
  return (
    packageJson.dependencies?.expo ?? packageJson.devDependencies?.expo ?? null
  );
}

function hasExpoDependency(packageJson: NpmPackage): boolean {
  return !!getExpoVersion(packageJson);
}

interface DetectedLockFile {
  lockFile: string;
  packageManager: 'npm' | 'yarn' | 'pnpm' | 'bun';
}

async function detectLockFile(
  packageFile: string,
): Promise<DetectedLockFile | null> {
  const candidates: {
    name: string;
    packageManager: 'npm' | 'yarn' | 'pnpm' | 'bun';
  }[] = [
    { name: 'bun.lock', packageManager: 'bun' },
    { name: 'yarn.lock', packageManager: 'yarn' },
    { name: 'package-lock.json', packageManager: 'npm' },
    { name: 'pnpm-lock.yaml', packageManager: 'pnpm' },
  ];

  const probes = await Promise.all(
    candidates.map(async ({ name, packageManager }) => {
      const lockFilePath = getSiblingFileName(packageFile, name);
      const content = await readLocalFile(lockFilePath, 'utf8');
      return content ? { lockFile: lockFilePath, packageManager } : null;
    }),
  );

  const found = probes.filter(
    (probe): probe is DetectedLockFile => probe !== null,
  );

  if (found.length > 1) {
    logger.warn(
      {
        packageFile,
        lockFiles: found.map((f) => f.lockFile),
      },
      'expo: Multiple lockfiles detected, using the first match',
    );
  }

  return found[0] ?? null;
}

/**
 * For each dependency listed in the Expo SDK compatibility matrix
 * (bundledNativeModules.json), constrain lookup to the range declared by Expo
 * by setting `allowedVersions` on the dep. This replaces the need to run
 * `npx expo install --fix`: future Renovate updates will stay within the
 * SDK-compatible range, and any proposed update will itself be compatible.
 */
function applySdkCompatibilityConstraints(
  deps: PackageDependency[],
  bundledModules: BundledNativeModules,
  sdkVersion: string,
): void {
  let constrainedCount = 0;
  for (const dep of deps) {
    const { depName } = dep;
    if (!depName) {
      continue;
    }
    const expectedRange = bundledModules[depName];
    if (!expectedRange) {
      continue;
    }
    // allowedVersions is a valid RenovateConfig field and is merged onto the
    // dep config during lookup (see workers/repository/process/fetch.ts).
    (dep as PackageDependency & { allowedVersions?: string }).allowedVersions =
      expectedRange;
    constrainedCount += 1;
  }
  if (constrainedCount > 0) {
    logger.debug(
      { sdkVersion, constrainedCount },
      'expo: Applied SDK compatibility constraints',
    );
  }
}

export async function extractAllPackageFiles(
  _config: ExtractConfig,
  matchedFiles: string[],
): Promise<PackageFile[] | null> {
  const packageFiles: PackageFile<ExpoManagerData>[] = [];

  for (const packageFile of matchedFiles) {
    const fileContent = await readLocalFile(packageFile, 'utf8');
    if (!fileContent) {
      logger.debug({ packageFile }, 'expo: Could not read file');
      continue;
    }

    let packageJson: NpmPackage;
    try {
      packageJson = JSON.parse(fileContent);
    } catch {
      logger.debug({ packageFile }, 'expo: Error parsing package.json');
      continue;
    }

    if (!hasExpoDependency(packageJson)) {
      logger.trace({ packageFile }, 'expo: No expo dependency found, skipping');
      continue;
    }

    const expoVersion = getExpoVersion(packageJson);
    logger.debug({ packageFile, expoVersion }, 'expo: Found expo project');

    const result = extractPackageJson(packageJson, packageFile);
    if (!result) {
      logger.debug({ packageFile }, 'expo: No dependencies found');
      continue;
    }

    const lockFileInfo = await detectLockFile(packageFile);
    const lockFiles = lockFileInfo ? [lockFileInfo.lockFile] : undefined;

    if (lockFileInfo) {
      logger.debug(
        {
          packageFile,
          lockFile: lockFileInfo.lockFile,
          packageManager: lockFileInfo.packageManager,
        },
        'expo: Detected lockfile',
      );
    }

    const sdkVersion = expoVersion ? getSdkVersion(expoVersion) : null;
    if (sdkVersion) {
      const bundledModules = await fetchBundledNativeModules(sdkVersion);
      if (bundledModules) {
        applySdkCompatibilityConstraints(
          result.deps,
          bundledModules,
          sdkVersion,
        );
      }
    }

    packageFiles.push({
      ...result,
      packageFile,
      lockFiles,
      managerData: {
        ...result.managerData,
        expoVersion,
        sdkVersion,
        packageManager: lockFileInfo?.packageManager,
      },
    });
  }

  if (packageFiles.length === 0) {
    logger.debug('expo: No expo projects found');
    return null;
  }

  return packageFiles;
}
