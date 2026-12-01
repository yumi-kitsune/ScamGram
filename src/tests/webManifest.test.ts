import {readFileSync} from 'fs';
import {resolve} from 'path';

type WebManifest = {
  id?: string,
  start_url: string,
  scope: string,
  scope_extensions: Array<{
    type: string,
    origin: string
  }>
};

const EXPECTED_SCOPE_EXTENSIONS = [
  {type: 'origin', origin: 'https://t.me'},
  {type: 'origin', origin: 'https://telegram.me'}
];

const manifests = [
  'site.webmanifest',
  'site_apple.webmanifest'
].map((fileName) => ({
  fileName,
  manifest: JSON.parse(readFileSync(resolve(__dirname, '../../public', fileName), 'utf8')) as WebManifest
}));

describe('PWA web manifests', () => {
  test.each(manifests)('$fileName has a stable identity and Telegram link scopes', ({manifest}) => {
    // Without an explicit id the installed app inherits its project-specific start URL.
    expect(manifest.id).toBeUndefined();
    expect(new URL(manifest.start_url, 'https://example.org/fork/site.webmanifest').pathname).toBe('/fork/');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.scope_extensions).toEqual(EXPECTED_SCOPE_EXTENSIONS);
  });

  test('desktop variants keep the same scope extensions', () => {
    expect(manifests[0].manifest.scope_extensions).toEqual(manifests[1].manifest.scope_extensions);
  });
});
