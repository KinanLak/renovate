import { logger } from '../../../logger/index.ts';
import * as memCache from '../../../util/cache/memory/index.ts';
import { Http } from '../../../util/http/index.ts';
import { regEx } from '../../../util/regex.ts';

const http = new Http('expo');

export type BundledNativeModules = Record<string, string>;

const sdkVersionRegex = regEx(/^[\s^~<>=]*(\d+)\./);

/**
 * Extracts the SDK version number from an Expo version string.
 * Examples:
 *   "~52.0.0" -> "52"
 *   "^51.0.1" -> "51"
 *   "50.0.0" -> "50"
 */
export function getSdkVersion(expoVersion: string): string | null {
  const match = sdkVersionRegex.exec(expoVersion);
  return match?.[1] ?? null;
}

/**
 * Fetches the bundledNativeModules.json for a given Expo SDK version.
 * This file contains the compatibility matrix of package versions.
 * Results are memoized per run so monorepos don't re-fetch the same SDK.
 */
export async function fetchBundledNativeModules(
  sdkVersion: string,
): Promise<BundledNativeModules | null> {
  const cacheKey = `expo-bundled-native-modules:${sdkVersion}`;
  const cached = memCache.get<Promise<BundledNativeModules | null> | undefined>(
    cacheKey,
  );
  if (cached !== undefined) {
    return cached;
  }

  const url = `https://raw.githubusercontent.com/expo/expo/sdk-${sdkVersion}/packages/expo/bundledNativeModules.json`;

  const promise = (async () => {
    try {
      logger.debug(
        { sdkVersion, url },
        'expo: Fetching bundledNativeModules.json',
      );
      const response = await http.getJsonUnchecked<BundledNativeModules>(url);
      const modules = response.body;
      logger.debug(
        { sdkVersion, packageCount: Object.keys(modules).length },
        'expo: Fetched bundledNativeModules.json',
      );
      return modules;
    } catch (err) {
      logger.warn(
        { sdkVersion, err },
        'expo: Failed to fetch bundledNativeModules.json',
      );
      return null;
    }
  })();

  memCache.set(cacheKey, promise);
  return promise;
}
