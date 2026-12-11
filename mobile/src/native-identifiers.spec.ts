/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// A native build needs a permanent name for the app on each platform. Expo Go ignores both, so a
// mistake here only shows when the first native build is made (or, worse, once the app is published,
// when the name can no longer change). These tests pin the name and check it is one each platform
// accepts.

const ROOT = join(__dirname, '..');

interface Config {
  expo: {
    scheme: string;
    ios?: { bundleIdentifier?: string };
    android?: { package?: string };
  };
}

const { expo } = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')) as Config;
const androidPackage = expo.android?.package ?? '';
const bundleIdentifier = expo.ios?.bundleIdentifier ?? '';

// Words Java reserves: Android refuses a package that uses one as a segment.
const JAVA_KEYWORDS = new Set(
  'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null'.split(
    ' ',
  ),
);

describe('Android package', () => {
  it('is the approved one', () => {
    expect(androidPackage).toBe('dev.darlintorres.qikledger');
  });

  it('is a valid Android application id: lowercase segments, at least two, none a Java keyword', () => {
    expect(androidPackage).toMatch(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/);
    for (const segment of androidPackage.split('.')) {
      expect(JAVA_KEYWORDS.has(segment)).toBe(false);
    }
  });

  it('is not a placeholder from a template or from Expo', () => {
    for (const placeholder of ['com.helloworld', 'com.placeholder.appid', 'com.example']) {
      expect(androidPackage.startsWith(placeholder)).toBe(false);
    }
  });

  it('does not claim the namespace of the real company the exercise is about', () => {
    expect(androidPackage.startsWith('com.qik')).toBe(false);
  });
});

describe('iOS bundle identifier', () => {
  it('is a valid one: letters, digits, hyphens and dots, at least two segments', () => {
    expect(bundleIdentifier).toMatch(/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/);
  });

  it('is the same name as the Android package, so the app has one identity', () => {
    expect(bundleIdentifier).toBe(androidPackage);
  });
});

describe('what the native build must not disturb', () => {
  it('keeps the deep-link scheme', () => {
    expect(expo.scheme).toBe('qikledger');
  });

  it('never commits the generated native folders (they are rebuilt from app.json)', () => {
    const ignored = readFileSync(join(ROOT, '.gitignore'), 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim());
    expect(ignored).toContain('/android');
    expect(ignored).toContain('/ios');
  });
});
