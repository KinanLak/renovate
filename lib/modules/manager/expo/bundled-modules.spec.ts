import * as httpMock from '../../../../test/http-mock.ts';
import { fetchBundledNativeModules, getSdkVersion } from './bundled-modules.ts';

describe('modules/manager/expo/bundled-modules', () => {
  describe('getSdkVersion', () => {
    it('extracts SDK version from tilde range', () => {
      expect(getSdkVersion('~52.0.0')).toBe('52');
    });

    it('extracts SDK version from caret range', () => {
      expect(getSdkVersion('^51.0.1')).toBe('51');
    });

    it('extracts SDK version from exact version', () => {
      expect(getSdkVersion('50.0.0')).toBe('50');
    });

    it('extracts SDK version from complex range', () => {
      expect(getSdkVersion('>=49.0.0 <50.0.0')).toBe('49');
    });

    it('returns null for invalid version', () => {
      expect(getSdkVersion('invalid')).toBeNull();
    });

    it('returns null for empty string', () => {
      expect(getSdkVersion('')).toBeNull();
    });

    it('returns null for non-semver prefixed strings', () => {
      // Prevents bogus sdk-X fetches for inputs like file: URLs.
      expect(getSdkVersion('file:./vendor-v1/expo.tgz')).toBeNull();
      expect(getSdkVersion('npm:expo-fork@1.2.3')).toBeNull();
    });
  });

  describe('fetchBundledNativeModules', () => {
    afterEach(() => {
      httpMock.clear(false);
    });

    it('fetches bundled modules for SDK version', async () => {
      const mockModules = {
        'expo-camera': '~15.0.0',
        'expo-location': '~17.0.0',
        'react-native-gesture-handler': '~2.16.0',
      };

      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-52/packages/expo/bundledNativeModules.json')
        .reply(200, mockModules);

      const result = await fetchBundledNativeModules('52');

      expect(result).toEqual(mockModules);
    });

    it('returns null on HTTP error', async () => {
      httpMock
        .scope('https://raw.githubusercontent.com')
        .get('/expo/expo/sdk-99/packages/expo/bundledNativeModules.json')
        .reply(404);

      const result = await fetchBundledNativeModules('99');

      expect(result).toBeNull();
    });
  });
});
