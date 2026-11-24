const fs = require('node:fs');
const path = require('node:path');

if (process.env.EAS_BUILD !== 'true') {
  console.log('Skipping EAS lockfile normalization outside EAS Build.');
  process.exit(0);
}

const lockfilePaths = [
  path.join(__dirname, '..', 'pnpm-lock.yaml'),
  path.join(__dirname, '..', 'package-lock.json'),
];
const lockfilePath = lockfilePaths.find((candidate) => fs.existsSync(candidate));
if (!lockfilePath) {
  throw new Error('No supported lockfile found for EAS Build.');
}
const lockfile = fs.readFileSync(lockfilePath, 'utf8');
const internalTarballUrl =
  /https?:\/\/package-firewall\.replit\.internal\/npm\//g;
const matches = lockfile.match(internalTarballUrl) || [];

if (matches.length === 0) {
  if (lockfile.includes('package-firewall.replit.internal')) {
    throw new Error(`Found an unsupported internal registry URL in ${path.basename(lockfilePath)}.`);
  }

  console.log(`No internal registry URLs found in ${path.basename(lockfilePath)}.`);
  process.exit(0);
}

const normalizedLockfile = lockfile.replace(
  internalTarballUrl,
  'https://registry.npmjs.org/',
);

if (normalizedLockfile.includes('package-firewall.replit.internal')) {
  throw new Error(`Could not normalize every internal registry URL in ${path.basename(lockfilePath)}.`);
}

fs.writeFileSync(lockfilePath, normalizedLockfile);
console.log(
  `Normalized ${matches.length} locked package URLs in ${path.basename(lockfilePath)} for EAS Build; integrity hashes are unchanged.`,
);
