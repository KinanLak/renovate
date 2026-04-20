import { isEmptyArray } from '@sindresorhus/is';
import upath from 'upath';
import { GlobalConfig } from '../../../config/global.ts';
import { TEMPORARY_ERROR } from '../../../constants/error-messages.ts';
import { logger } from '../../../logger/index.ts';
import { exec } from '../../../util/exec/index.ts';
import type { ExecOptions } from '../../../util/exec/types.ts';
import { readLocalFile, writeLocalFile } from '../../../util/fs/index.ts';
import { processHostRules } from '../npm/post-update/rules.ts';
import {
  getNpmrcContent,
  resetNpmrcContent,
  updateNpmrcContent,
} from '../npm/utils.ts';
import type { UpdateArtifact, UpdateArtifactsResult } from '../types.ts';
import type { ExpoManagerData } from './types.ts';

type PackageManager = 'npm' | 'yarn' | 'pnpm' | 'bun';

function getInstallCommand(
  packageManager: PackageManager,
  ignoreScripts: boolean,
): string {
  const base = `${packageManager} install`;
  return ignoreScripts ? `${base} --ignore-scripts` : base;
}

function getToolConstraints(
  packageManager: PackageManager,
  config: UpdateArtifact['config'],
): ExecOptions['toolConstraints'] {
  return [
    {
      toolName: 'node',
      constraint: config.constraints?.node,
    },
    {
      toolName: packageManager,
      constraint: config.constraints?.[packageManager],
    },
  ];
}

export async function updateArtifacts(
  updateArtifact: UpdateArtifact<ExpoManagerData>,
): Promise<UpdateArtifactsResult[] | null> {
  const { packageFileName, updatedDeps, newPackageFileContent, config } =
    updateArtifact;
  logger.debug(`expo.updateArtifacts(${packageFileName})`);

  if (isEmptyArray(updatedDeps)) {
    logger.debug('expo: No updated deps - returning null');
    return null;
  }

  const lockFile = updatedDeps[0]?.lockFiles?.[0] ?? config.lockFiles?.[0];
  if (!lockFile) {
    logger.debug('expo: No lockfile to regenerate - returning null');
    return null;
  }

  const oldLockFileContent = await readLocalFile(lockFile);
  if (!oldLockFileContent) {
    logger.debug({ lockFile }, 'expo: Lockfile not found on disk');
    return null;
  }

  const packageManager: PackageManager =
    updatedDeps[0]?.managerData?.packageManager ?? 'npm';

  const pkgFileDir = upath.dirname(packageFileName);
  const ignoreScripts =
    !GlobalConfig.get('allowScripts') || !!config.ignoreScripts;

  const npmrcContent = await getNpmrcContent(pkgFileDir);
  const { additionalNpmrcContent } = processHostRules();
  await updateNpmrcContent(pkgFileDir, npmrcContent, additionalNpmrcContent);

  try {
    await writeLocalFile(packageFileName, newPackageFileContent);

    const cmd = getInstallCommand(packageManager, ignoreScripts);
    const execOptions: ExecOptions = {
      cwdFile: packageFileName,
      docker: {},
      toolConstraints: getToolConstraints(packageManager, config),
    };

    logger.debug(
      { cmd, lockFile, packageManager },
      'expo: Regenerating lockfile',
    );
    await exec(cmd, execOptions);

    await resetNpmrcContent(pkgFileDir, npmrcContent);

    const newLockFileContent = await readLocalFile(lockFile);
    if (
      !newLockFileContent ||
      Buffer.compare(oldLockFileContent, newLockFileContent) === 0
    ) {
      logger.debug({ lockFile }, 'expo: Lockfile unchanged');
      return null;
    }

    return [
      {
        file: {
          type: 'addition',
          path: lockFile,
          contents: newLockFileContent,
        },
      },
    ];
  } catch (err) {
    if (err.message === TEMPORARY_ERROR) {
      throw err;
    }
    logger.warn(
      { packageFileName, err },
      'expo: Failed to regenerate lockfile',
    );
    return [
      {
        artifactError: {
          fileName: packageFileName,
          stderr: err.message,
        },
      },
    ];
  }
}
