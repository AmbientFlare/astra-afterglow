// Builds the plugin and makes one zip for Chrome and Edge, and one for Firefox.
import {execFileSync} from 'node:child_process';
import {cpSync, readFileSync, rmSync, writeFileSync, mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}release`;
execFileSync('npm', ['run', 'build'], {cwd: root, stdio: 'inherit'});
rmSync(out, {recursive: true, force: true});
mkdirSync(out);
const {version} = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));

for (const browser of ['chrome', 'firefox']) {
  const dir = `${out}/${browser}`;
  cpSync(`${root}dist`, dir, {recursive: true});
  const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'));
  manifest.version = version;
  if (browser === 'firefox') {
    delete manifest.minimum_chrome_version;
    manifest.browser_specific_settings = {
      gecko: {
        id: 'music@watchastra.com',
        strict_min_version: '140.0',
        // Song names go to LRCLIB when it looks for lyrics. No category names that; this is the nearest.
        data_collection_permissions: {required: ['websiteContent']},
      },
    };
  }
  writeFileSync(`${dir}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  execFileSync('zip', ['-qr', '-X', `${out}/astra-afterglow-${browser}.zip`, '.'], {cwd: dir});
}
console.log(`Made both zips in ${out}`);
