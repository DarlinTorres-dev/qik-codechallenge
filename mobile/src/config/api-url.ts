const BACKEND_PORT = 3000;
const ANDROID_EMULATOR_HOST = '10.0.2.2'; // the emulator's alias for the PC's localhost

export interface ApiUrlInputs {
  /** EXPO_PUBLIC_API_URL: an explicit override (e.g. a tunnel or a staging server). */
  envUrl?: string;
  /** Where Metro is served ("192.168.1.20:8081"): the PC's LAN address, known to Expo Go. */
  hostUri?: string | null;
  platform: string;
  /** Plain http is only acceptable while developing. A release build requires https. */
  allowInsecureHttp: boolean;
}

/**
 * Decides which backend the app talks to, without anybody editing code:
 *  1. EXPO_PUBLIC_API_URL when set;
 *  2. otherwise the same machine that serves the JS bundle (Expo Go on a phone in the same Wi-Fi
 *     reaches the PC by its LAN address, never by `localhost`, which would be the phone itself);
 *  3. otherwise localhost (iOS simulator, web) or 10.0.2.2 (Android emulator).
 */
export function resolveApiUrl(inputs: ApiUrlInputs): string {
  const url = pickUrl(inputs);
  const parsed = parse(url);
  if (parsed.protocol === 'http:' && !inputs.allowInsecureHttp) {
    throw new Error(`The API URL must use https in a release build (got ${parsed.origin})`);
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function pickUrl({ envUrl, hostUri, platform }: ApiUrlInputs): string {
  const explicit = envUrl?.trim();
  if (explicit) {
    return explicit;
  }
  const host = hostUri?.split(':')[0]?.trim();
  if (host) {
    return `http://${host}:${BACKEND_PORT}`;
  }
  return `http://${platform === 'android' ? ANDROID_EMULATOR_HOST : 'localhost'}:${BACKEND_PORT}`;
}

function parse(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid API URL: "${url}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`The API URL must be http(s): "${url}"`);
  }
  return parsed;
}
