// Writes the Scoop and winget manifests for a released Windows installer.
// The release workflow runs it: node scripts/packages.js RestYourEyes_1.2.3_x64-setup.exe
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const REPO = 'https://github.com/MalekD5/restyoureyes';
const LICENSE = 'GPL-3.0-only';
const SUMMARY = 'A tiny tray app for the 20-20-20 rule';
const WINGET_ID = 'MalekD5.RestYourEyes';
const WINGET_SCHEMA = '1.28.0';

const installer = process.argv[2];
const file = path.basename(installer ?? '');
const version = file.match(/^RestYourEyes_(\d+\.\d+\.\d+)_x64-setup\.exe$/)?.[1];
if (!version) {
  console.error('Usage: node scripts/packages.js <folder>/RestYourEyes_<version>_x64-setup.exe');
  process.exit(1);
}
const url = `${REPO}/releases/download/v${version}/${file}`;
const hash = createHash('sha256').update(fs.readFileSync(installer)).digest('hex');

function write(name, text) {
  const target = path.join(__dirname, '..', name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  console.log(name);
}

// Scoop unpacks the installer instead of running it.
write('bucket/restyoureyes.json', JSON.stringify({
  version,
  description: `${SUMMARY}: every 20 minutes, look 20 feet away for 20 seconds.`,
  homepage: REPO,
  license: LICENSE,
  suggest: { 'Microsoft Edge WebView2': 'extras/webview2' },
  architecture: { '64bit': { url: `${url}#/dl.7z`, hash } },
  pre_install: 'Remove-Item "$dir\\`$*", "$dir\\uninst*" -Force -Recurse',
  shortcuts: [['restyoureyes.exe', 'Rest Your Eyes']],
  // Also runs before an update, which must keep "Start when I log in".
  pre_uninstall: "if ($cmd -eq 'uninstall') { Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'Rest Your Eyes' -ErrorAction SilentlyContinue }",
}, null, 4) + '\n');

function winget(suffix, type, body) {
  write(`winget/${WINGET_ID}${suffix}.yaml`, `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${WINGET_SCHEMA}.schema.json

PackageIdentifier: ${WINGET_ID}
PackageVersion: ${version}
${body}
ManifestType: ${type}
ManifestVersion: ${WINGET_SCHEMA}
`);
}

winget('', 'version', 'DefaultLocale: en-US');

winget('.installer', 'installer', `InstallerType: nullsoft
Scope: user
InstallModes:
- interactive
- silent
UpgradeBehavior: install
ProductCode: Rest Your Eyes
Installers:
- Architecture: x64
  InstallerUrl: ${url}
  InstallerSha256: ${hash.toUpperCase()}`);

winget('.locale.en-US', 'defaultLocale', `PackageLocale: en-US
Publisher: MalekD5
PublisherUrl: https://github.com/MalekD5
PublisherSupportUrl: ${REPO}/issues
PackageName: Rest Your Eyes
PackageUrl: ${REPO}
License: ${LICENSE}
LicenseUrl: ${REPO}/blob/v${version}/LICENSE
ShortDescription: ${SUMMARY}
Description: Every 20 minutes, a box with a countdown appears on every monitor and reminds you to look at something 20 feet away for 20 seconds. Time away from the computer counts as rest.
Moniker: restyoureyes
Tags:
- 20-20-20
- break
- eyes
- health
- reminder
- timer
ReleaseNotesUrl: ${REPO}/releases/tag/v${version}`);
