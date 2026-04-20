import _fs from 'fs-extra';
import { GlobalConfig } from '../../../config/global.ts';
import { exec as _exec } from '../../../util/exec/index.ts';
import { updateArtifacts } from './artifacts.ts';

vi.mock('../../../util/exec/index.ts');
vi.mock('fs-extra');
vi.mock('../npm/post-update/rules.ts', () => ({
  processHostRules: () => ({ additionalNpmrcContent: '' }),
}));
vi.mock('../npm/utils.ts', () => ({
  getNpmrcContent: () => Promise.resolve(''),
  updateNpmrcContent: () => Promise.resolve(),
  resetNpmrcContent: () => Promise.resolve(),
}));

const exec = vi.mocked(_exec);
const fs = vi.mocked(_fs);

const oldLock = Buffer.from('old lock content');
const newLock = Buffer.from('new lock content');

describe('modules/manager/expo/artifacts', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    GlobalConfig.set({ localDir: '/tmp/repo', allowScripts: true });
  });

  describe('updateArtifacts', () => {
    it('returns null when no deps to update', async () => {
      const result = await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [],
        newPackageFileContent: '{}',
        config: {},
      });

      expect(result).toBeNull();
      expect(exec).not.toHaveBeenCalled();
    });

    it('returns null when no lockfile is declared', async () => {
      const result = await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [{ depName: 'expo' }],
        newPackageFileContent: '{}',
        config: {},
      });

      expect(result).toBeNull();
      expect(exec).not.toHaveBeenCalled();
    });

    it('returns null when lockfile is declared but missing from disk', async () => {
      fs.readFile.mockResolvedValueOnce(null as never);

      const result = await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [
          {
            depName: 'expo',
            lockFiles: ['yarn.lock'],
            managerData: { packageManager: 'yarn' },
          },
        ],
        newPackageFileContent: '{}',
        config: {},
      });

      expect(result).toBeNull();
      expect(exec).not.toHaveBeenCalled();
    });

    it('runs yarn install and returns the updated lockfile', async () => {
      fs.readFile
        .mockResolvedValueOnce(oldLock as never)
        .mockResolvedValueOnce(newLock as never);
      exec.mockResolvedValue({ stdout: '', stderr: '' } as never);

      const result = await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [
          {
            depName: 'expo',
            lockFiles: ['yarn.lock'],
            managerData: { packageManager: 'yarn' },
          },
        ],
        newPackageFileContent: '{"original": true}',
        config: {},
      });

      expect(exec).toHaveBeenCalledTimes(1);
      expect(exec).toHaveBeenCalledWith('yarn install', expect.any(Object));
      expect(result).toEqual([
        {
          file: {
            type: 'addition',
            path: 'yarn.lock',
            contents: newLock,
          },
        },
      ]);
    });

    it('uses npm install for npm lockfiles', async () => {
      fs.readFile
        .mockResolvedValueOnce(oldLock as never)
        .mockResolvedValueOnce(newLock as never);
      exec.mockResolvedValue({ stdout: '', stderr: '' } as never);

      await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [
          {
            depName: 'expo',
            lockFiles: ['package-lock.json'],
            managerData: { packageManager: 'npm' },
          },
        ],
        newPackageFileContent: '{"original": true}',
        config: {},
      });

      expect(exec).toHaveBeenCalledWith('npm install', expect.any(Object));
    });

    it('uses pnpm install for pnpm lockfiles', async () => {
      fs.readFile
        .mockResolvedValueOnce(oldLock as never)
        .mockResolvedValueOnce(newLock as never);
      exec.mockResolvedValue({ stdout: '', stderr: '' } as never);

      await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [
          {
            depName: 'expo',
            lockFiles: ['pnpm-lock.yaml'],
            managerData: { packageManager: 'pnpm' },
          },
        ],
        newPackageFileContent: '{"original": true}',
        config: {},
      });

      expect(exec).toHaveBeenCalledWith('pnpm install', expect.any(Object));
    });

    it('uses bun install for bun lockfiles', async () => {
      fs.readFile
        .mockResolvedValueOnce(oldLock as never)
        .mockResolvedValueOnce(newLock as never);
      exec.mockResolvedValue({ stdout: '', stderr: '' } as never);

      await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [
          {
            depName: 'expo',
            lockFiles: ['bun.lock'],
            managerData: { packageManager: 'bun' },
          },
        ],
        newPackageFileContent: '{"original": true}',
        config: {},
      });

      expect(exec).toHaveBeenCalledWith('bun install', expect.any(Object));
    });

    it('adds --ignore-scripts when allowScripts is disabled globally', async () => {
      GlobalConfig.set({ localDir: '/tmp/repo', allowScripts: false });
      fs.readFile
        .mockResolvedValueOnce(oldLock as never)
        .mockResolvedValueOnce(newLock as never);
      exec.mockResolvedValue({ stdout: '', stderr: '' } as never);

      await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [
          {
            depName: 'expo',
            lockFiles: ['yarn.lock'],
            managerData: { packageManager: 'yarn' },
          },
        ],
        newPackageFileContent: '{"original": true}',
        config: {},
      });

      expect(exec).toHaveBeenCalledWith(
        'yarn install --ignore-scripts',
        expect.any(Object),
      );
    });

    it('adds --ignore-scripts when ignoreScripts is set on the repo', async () => {
      fs.readFile
        .mockResolvedValueOnce(oldLock as never)
        .mockResolvedValueOnce(newLock as never);
      exec.mockResolvedValue({ stdout: '', stderr: '' } as never);

      await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [
          {
            depName: 'expo',
            lockFiles: ['pnpm-lock.yaml'],
            managerData: { packageManager: 'pnpm' },
          },
        ],
        newPackageFileContent: '{"original": true}',
        config: { ignoreScripts: true },
      });

      expect(exec).toHaveBeenCalledWith(
        'pnpm install --ignore-scripts',
        expect.any(Object),
      );
    });

    it('returns null when the lockfile is unchanged after install', async () => {
      fs.readFile
        .mockResolvedValueOnce(oldLock as never)
        .mockResolvedValueOnce(oldLock as never);
      exec.mockResolvedValue({ stdout: '', stderr: '' } as never);

      const result = await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [
          {
            depName: 'expo',
            lockFiles: ['yarn.lock'],
            managerData: { packageManager: 'yarn' },
          },
        ],
        newPackageFileContent: '{"original": true}',
        config: {},
      });

      expect(result).toBeNull();
    });

    it('returns an artifact error when install fails', async () => {
      fs.readFile.mockResolvedValueOnce(oldLock as never);
      exec.mockRejectedValue(new Error('install failed'));

      const result = await updateArtifacts({
        packageFileName: 'package.json',
        updatedDeps: [
          {
            depName: 'expo',
            lockFiles: ['yarn.lock'],
            managerData: { packageManager: 'yarn' },
          },
        ],
        newPackageFileContent: '{"original": true}',
        config: {},
      });

      expect(result).toEqual([
        {
          artifactError: {
            fileName: 'package.json',
            stderr: 'install failed',
          },
        },
      ]);
    });
  });
});
