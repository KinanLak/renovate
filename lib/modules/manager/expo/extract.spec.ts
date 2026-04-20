import * as httpMock from '../../../../test/http-mock.ts';
import { fs } from '../../../../test/util.ts';
import { logger } from '../../../logger/index.ts';
import { extractAllPackageFiles } from './extract.ts';

vi.mock('../../../util/fs/index.ts');

describe('modules/manager/expo/extract', () => {
  afterEach(() => {
    httpMock.clear(false);
  });

  describe('extractAllPackageFiles', () => {
    it('returns null for non-expo projects', async () => {
      fs.readLocalFile.mockResolvedValue(
        JSON.stringify({
          name: 'test-app',
          dependencies: {
            react: '^18.0.0',
          },
        }),
      );

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result).toBeNull();
    });

    it('extracts dependencies from expo project', async () => {
      const mockBundledModules = {
        'expo-camera': '~15.0.0',
      };

      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-52/packages/expo/bundledNativeModules.json')
        .reply(200, mockBundledModules);

      fs.readLocalFile.mockResolvedValue(
        JSON.stringify({
          name: 'test-expo-app',
          dependencies: {
            expo: '~52.0.0',
            'expo-camera': '~15.0.0',
            react: '^18.0.0',
          },
          devDependencies: {
            typescript: '^5.0.0',
          },
        }),
      );
      fs.getSiblingFileName.mockReturnValue('yarn.lock');

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result).not.toBeNull();
      expect(result).toHaveLength(1);
      expect(result![0].packageFile).toBe('package.json');
      expect(result![0].deps).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ depName: 'expo' }),
          expect.objectContaining({ depName: 'expo-camera' }),
          expect.objectContaining({ depName: 'react' }),
        ]),
      );
    });

    it('stores expo version and SDK version in managerData', async () => {
      const mockBundledModules = {};

      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-52/packages/expo/bundledNativeModules.json')
        .reply(200, mockBundledModules);

      fs.readLocalFile.mockResolvedValue(
        JSON.stringify({
          name: 'test-expo-app',
          dependencies: {
            expo: '~52.0.0',
          },
        }),
      );
      fs.getSiblingFileName.mockReturnValue('yarn.lock');

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result![0].managerData?.expoVersion).toBe('~52.0.0');
      expect(result![0].managerData?.sdkVersion).toBe('52');
    });

    it('applies allowedVersions from bundledNativeModules to matching deps', async () => {
      const mockBundledModules = {
        'expo-camera': '~15.0.0',
        'react-native-gesture-handler': '~2.16.0',
      };

      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-52/packages/expo/bundledNativeModules.json')
        .reply(200, mockBundledModules);

      fs.readLocalFile.mockResolvedValue(
        JSON.stringify({
          name: 'test-expo-app',
          dependencies: {
            expo: '~52.0.0',
            'expo-camera': '~14.0.0',
            'react-native-gesture-handler': '~2.15.0',
            react: '^18.0.0',
          },
        }),
      );
      fs.getSiblingFileName.mockReturnValue('yarn.lock');

      const result = await extractAllPackageFiles({}, ['package.json']);
      const depByName = (name: string) =>
        result![0].deps.find((d) => d.depName === name) as
          | (NonNullable<typeof result>[number]['deps'][number] & {
              allowedVersions?: string;
            })
          | undefined;

      expect(depByName('expo-camera')?.allowedVersions).toBe('~15.0.0');
      expect(depByName('react-native-gesture-handler')?.allowedVersions).toBe(
        '~2.16.0',
      );
      // `react` is not in the compatibility matrix, so it stays unconstrained.
      expect(depByName('react')?.allowedVersions).toBeUndefined();
      // `expo` itself is not in the matrix either.
      expect(depByName('expo')?.allowedVersions).toBeUndefined();
    });

    it('leaves deps unconstrained when bundledNativeModules fetch fails', async () => {
      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-52/packages/expo/bundledNativeModules.json')
        .reply(500);

      fs.readLocalFile.mockResolvedValue(
        JSON.stringify({
          name: 'test-expo-app',
          dependencies: {
            expo: '~52.0.0',
            'expo-camera': '~14.0.0',
          },
        }),
      );
      fs.getSiblingFileName.mockReturnValue('yarn.lock');

      const result = await extractAllPackageFiles({}, ['package.json']);
      const cameraDep = result![0].deps.find(
        (d) => d.depName === 'expo-camera',
      ) as
        | (NonNullable<typeof result>[number]['deps'][number] & {
            allowedVersions?: string;
          })
        | undefined;
      expect(cameraDep?.allowedVersions).toBeUndefined();
      expect(result![0].managerData?.expoVersion).toBe('~52.0.0');
    });

    it('detects yarn lockfile', async () => {
      const mockBundledModules = {};

      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-51/packages/expo/bundledNativeModules.json')
        .reply(200, mockBundledModules);

      fs.getSiblingFileName.mockImplementation(
        (_packageFile: string, fileName: string) => fileName,
      );
      fs.readLocalFile.mockImplementation((path: string) => {
        if (path === 'package.json') {
          return Promise.resolve(
            JSON.stringify({
              name: 'test-expo-app',
              dependencies: {
                expo: '~51.0.0',
              },
            }),
          );
        }
        if (path === 'yarn.lock') {
          return Promise.resolve('# yarn lockfile v1\n');
        }
        return Promise.resolve(null);
      });

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result![0].lockFiles).toEqual(['yarn.lock']);
      expect(result![0].managerData?.packageManager).toBe('yarn');
    });

    it('detects pnpm lockfile', async () => {
      const mockBundledModules = {};

      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-51/packages/expo/bundledNativeModules.json')
        .reply(200, mockBundledModules);

      fs.getSiblingFileName.mockImplementation(
        (_packageFile: string, fileName: string) => fileName,
      );
      fs.readLocalFile.mockImplementation((path: string) => {
        if (path === 'package.json') {
          return Promise.resolve(
            JSON.stringify({
              name: 'test-expo-app',
              dependencies: {
                expo: '~51.0.0',
              },
            }),
          );
        }
        if (path === 'pnpm-lock.yaml') {
          return Promise.resolve('lockfileVersion: 5.4\n');
        }
        return Promise.resolve(null);
      });

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result![0].lockFiles).toEqual(['pnpm-lock.yaml']);
      expect(result![0].managerData?.packageManager).toBe('pnpm');
    });

    it('detects bun lockfile', async () => {
      const mockBundledModules = {};

      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-51/packages/expo/bundledNativeModules.json')
        .reply(200, mockBundledModules);

      fs.getSiblingFileName.mockImplementation(
        (_packageFile: string, fileName: string) => fileName,
      );
      fs.readLocalFile.mockImplementation((path: string) => {
        if (path === 'package.json') {
          return Promise.resolve(
            JSON.stringify({
              name: 'test-expo-app',
              dependencies: {
                expo: '~51.0.0',
              },
            }),
          );
        }
        if (path === 'bun.lock') {
          return Promise.resolve('bun lockfile content');
        }
        return Promise.resolve(null);
      });

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result![0].lockFiles).toEqual(['bun.lock']);
      expect(result![0].managerData?.packageManager).toBe('bun');
    });

    it('warns when multiple lockfiles are present and uses the first match', async () => {
      const mockBundledModules = {};

      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-51/packages/expo/bundledNativeModules.json')
        .reply(200, mockBundledModules);

      fs.getSiblingFileName.mockImplementation(
        (_packageFile: string, fileName: string) => fileName,
      );
      fs.readLocalFile.mockImplementation((path: string) => {
        if (path === 'package.json') {
          return Promise.resolve(
            JSON.stringify({
              name: 'test-expo-app',
              dependencies: {
                expo: '~51.0.0',
              },
            }),
          );
        }
        // Two lockfiles present: bun.lock wins because it's probed first.
        if (path === 'bun.lock') {
          return Promise.resolve('bun lockfile content');
        }
        if (path === 'yarn.lock') {
          return Promise.resolve('# yarn lockfile v1\n');
        }
        return Promise.resolve(null);
      });

      const warnSpy = vi.spyOn(logger, 'warn');

      const result = await extractAllPackageFiles({}, ['package.json']);

      expect(result![0].lockFiles).toEqual(['bun.lock']);
      expect(result![0].managerData?.packageManager).toBe('bun');
      expect(warnSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          lockFiles: expect.arrayContaining(['bun.lock', 'yarn.lock']),
        }),
        'expo: Multiple lockfiles detected, using the first match',
      );
    });

    it('handles expo in devDependencies', async () => {
      const mockBundledModules = {};

      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-51/packages/expo/bundledNativeModules.json')
        .reply(200, mockBundledModules);

      fs.readLocalFile.mockResolvedValue(
        JSON.stringify({
          name: 'test-expo-app',
          devDependencies: {
            expo: '~51.0.0',
          },
        }),
      );
      fs.getSiblingFileName.mockReturnValue('yarn.lock');

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result).not.toBeNull();
      expect(result![0].managerData?.expoVersion).toBe('~51.0.0');
    });

    it('returns null for unreadable files', async () => {
      fs.readLocalFile.mockResolvedValue(null);

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result).toBeNull();
    });

    it('returns null for invalid JSON', async () => {
      fs.readLocalFile.mockResolvedValue('not valid json');

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result).toBeNull();
    });

    it('continues gracefully when bundledNativeModules fetch fails', async () => {
      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-52/packages/expo/bundledNativeModules.json')
        .reply(500);

      fs.readLocalFile.mockResolvedValue(
        JSON.stringify({
          name: 'test-expo-app',
          dependencies: {
            expo: '~52.0.0',
          },
        }),
      );
      fs.getSiblingFileName.mockReturnValue('yarn.lock');

      const result = await extractAllPackageFiles({}, ['package.json']);
      expect(result).not.toBeNull();
      expect(result![0].managerData?.expoVersion).toBe('~52.0.0');
    });
  });
});
