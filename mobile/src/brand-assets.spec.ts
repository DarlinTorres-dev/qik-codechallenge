/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { SPLASH_MARK_SIZE } from './navigation/RootNavigator';
import { colors } from './ui/theme';

// The app icon, the adaptive icon and the splash are files plus configuration that no screen test
// touches, and a mistake in them only shows in a release build: Expo Go never displays them. These
// tests check what can be checked without one: that every file the config points to exists, has the
// shape each platform demands, and keeps the mark inside the area the platform will not crop.

const ROOT = join(__dirname, '..');

interface Config {
  expo: {
    name: string;
    scheme: string;
    icon: string;
    android: {
      adaptiveIcon: {
        backgroundColor: string;
        foregroundImage: string;
        backgroundImage: string;
        monochromeImage: string;
      };
    };
    web: { favicon: string };
    plugins: (string | [string, Record<string, unknown>])[];
  };
}

const config = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')) as Config;
const { expo } = config;

const splashPlugin = expo.plugins.find(
  (plugin): plugin is [string, Record<string, unknown>] =>
    Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
);

interface Png {
  width: number;
  height: number;
  /** 2 = RGB (no transparency), 6 = RGBA. */
  colorType: number;
  /** Row-major bytes of the decoded pixels. */
  pixels: Buffer;
  channels: number;
}

/** A minimal PNG reader: 8-bit, non-interlaced RGB or RGBA, which is what the generator writes. */
function readPng(relativePath: string): Png {
  const data = readFileSync(join(ROOT, relativePath));
  expect(data.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  const bitDepth = data[24];
  const colorType = data[25];
  const interlace = data[28];
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
    throw new Error(`${relativePath}: unsupported PNG (depth ${bitDepth}, type ${colorType})`);
  }
  const channels = colorType === 6 ? 4 : 3;

  const chunks: Buffer[] = [];
  for (let offset = 8; offset < data.length;) {
    const length = data.readUInt32BE(offset);
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') {
      chunks.push(data.subarray(offset + 8, offset + 8 + length));
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));

  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0;
      let value = line[x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += Math.floor((left + up) / 2);
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      pixels[y * stride + x] = value & 0xff;
    }
  }
  return { width, height, colorType, pixels, channels };
}

function pixelAt(png: Png, x: number, y: number): number[] {
  const start = (y * png.width + x) * png.channels;
  return [...png.pixels.subarray(start, start + png.channels)];
}

/** The largest distance from the centre of any pixel that is visibly drawn (not transparent). */
function farthestDrawnPixel(png: Png): number {
  const cx = png.width / 2;
  const cy = png.height / 2;
  let farthest = 0;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      if (png.pixels[(y * png.width + x) * 4 + 3] > 8) {
        farthest = Math.max(farthest, Math.hypot(x + 0.5 - cx, y + 0.5 - cy));
      }
    }
  }
  return farthest;
}

/** How many fully drawn pixels are within `tolerance` (per channel) of a colour. */
function countColour(png: Png, color: string, tolerance = 6): number {
  const [r, g, b] = rgbOf(color);
  let count = 0;
  for (let i = 0; i < png.pixels.length; i += png.channels) {
    const opaque = png.channels === 4 ? png.pixels[i + 3] === 255 : true;
    if (
      opaque &&
      Math.abs(png.pixels[i] - r) <= tolerance &&
      Math.abs(png.pixels[i + 1] - g) <= tolerance &&
      Math.abs(png.pixels[i + 2] - b) <= tolerance
    ) {
      count++;
    }
  }
  return count;
}

const hex = (color: string) => color.replace('#', '').toLowerCase();
const rgbOf = (color: string) => [0, 2, 4].map((i) => parseInt(hex(color).slice(i, i + 2), 16));

describe('files the Expo config points to', () => {
  const adaptive = expo.android.adaptiveIcon;
  const splashImage = splashPlugin?.[1].image as string;

  it.each([
    ['icon', expo.icon],
    ['adaptive foreground', adaptive.foregroundImage],
    ['adaptive background', adaptive.backgroundImage],
    ['adaptive monochrome', adaptive.monochromeImage],
    ['favicon', expo.web.favicon],
    ['splash image', splashImage],
  ])('%s exists and is a PNG', (_name, file) => {
    expect(typeof file).toBe('string');
    expect(existsSync(join(ROOT, file))).toBe(true);
    expect(file.endsWith('.png')).toBe(true); // the splash plugin only accepts PNG
  });

  it('has the splash plugin configured', () => {
    expect(splashPlugin).toBeDefined();
  });
});

describe('icon', () => {
  const icon = readPng(expo.icon);

  it('is 1024 x 1024', () => {
    expect([icon.width, icon.height]).toEqual([1024, 1024]);
  });

  it('has no transparency: iOS rejects an icon with an alpha channel', () => {
    expect(icon.colorType).toBe(2);
  });

  it('is filled with white, the background the logo is designed for', () => {
    const background = rgbOf(colors.surface);
    for (const [x, y] of [
      [0, 0],
      [1023, 0],
      [0, 1023],
      [1023, 1023],
    ]) {
      expect(pixelAt(icon, x, y)).toEqual(background);
    }
  });
});

describe('Android adaptive icon', () => {
  const adaptive = expo.android.adaptiveIcon;

  it('uses white as its background, the one the logo is designed for', () => {
    expect(hex(adaptive.backgroundColor)).toBe(hex(colors.surface));
    expect(pixelAt(readPng(adaptive.backgroundImage), 512, 512)).toEqual(rgbOf(colors.surface));
  });

  it.each([
    ['foreground', adaptive.foregroundImage],
    ['monochrome', adaptive.monochromeImage],
  ])('%s is 1024 x 1024 with transparency', (_name, file) => {
    const png = readPng(file);
    expect([png.width, png.height]).toEqual([1024, 1024]);
    expect(png.colorType).toBe(6);
    expect(pixelAt(png, 0, 0)[3]).toBe(0); // a transparent corner
  });

  it.each([
    ['foreground', adaptive.foregroundImage],
    ['monochrome', adaptive.monochromeImage],
  ])('%s keeps the mark inside the circle Android never crops', (_name, file) => {
    // The visible area is a circle of 66 % of the canvas: radius 0.33 * 1024 = 338 px.
    expect(farthestDrawnPixel(readPng(file))).toBeLessThanOrEqual(0.33 * 1024 + 2);
  });

  it('draws something (the mark is not lost)', () => {
    expect(farthestDrawnPixel(readPng(adaptive.foregroundImage))).toBeGreaterThan(200);
  });
});

describe('splash', () => {
  const options = splashPlugin?.[1] ?? {};

  it('has white as its background, the one the logo is designed for', () => {
    expect(hex(options.backgroundColor as string)).toBe(hex(colors.surface));
  });

  it('uses a transparent image whose mark stays inside the Android 12 circular mask', () => {
    const png = readPng(options.image as string);
    expect([png.width, png.height]).toEqual([1024, 1024]);
    expect(png.colorType).toBe(6);
    expect(pixelAt(png, 0, 0)[3]).toBe(0);
    expect(farthestDrawnPixel(png)).toBeLessThanOrEqual(0.33 * 1024 + 2);
  });

  it('is shown at the same size as the in-app loading screen shows it', () => {
    expect(options.imageWidth).toBe(SPLASH_MARK_SIZE);
  });
});

describe('favicon', () => {
  it('is 48 x 48', () => {
    const png = readPng(expo.web.favicon);
    expect([png.width, png.height]).toEqual([48, 48]);
  });
});

describe('the rest of the Expo config is untouched', () => {
  it('keeps the app name, the deep-link scheme and secure storage', () => {
    expect(expo.name).toBe('Qik Banco Digital');
    expect(expo.scheme).toBe('qikledger');
    expect(expo.plugins).toContain('expo-secure-store');
  });
});

// The three blues of the Qik logo, measured from the supplied artwork.
const LOGO_BLUES = ['#0082CD', '#4DBAFF', '#003B73'];

describe('the logo replica keeps the colours of the original', () => {
  it.each([
    ['icon', expo.icon],
    ['adaptive foreground', expo.android.adaptiveIcon.foregroundImage],
    ['splash image', splashPlugin?.[1].image as string],
    ['in-app logo', 'assets/logo.png'],
  ])('%s has each of the three blues in quantity', (_name, file) => {
    const png = readPng(file);
    for (const blue of LOGO_BLUES) {
      expect(countColour(png, blue)).toBeGreaterThan(2000);
    }
  });

  it('the monochrome icon is a single colour (the system tints it)', () => {
    const png = readPng(expo.android.adaptiveIcon.monochromeImage);
    for (const blue of LOGO_BLUES) {
      expect(countColour(png, blue, 30)).toBe(0);
    }
    expect(countColour(png, '#FFFFFF', 0)).toBeGreaterThan(5000);
  });
});

describe('in-app logo', () => {
  const logo = readPng('assets/logo.png');

  it('is 512 x 512 with transparency, so it can sit on any tile', () => {
    expect([logo.width, logo.height]).toEqual([512, 512]);
    expect(logo.colorType).toBe(6);
    expect(pixelAt(logo, 0, 0)[3]).toBe(0);
  });

  it('fills most of its canvas (tight crop, no wasted margin)', () => {
    expect(farthestDrawnPixel(logo)).toBeGreaterThan(0.4 * 512);
  });
});
