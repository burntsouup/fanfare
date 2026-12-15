import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (name) => readFile(path.join(root, name), 'utf8')
const pkg = JSON.parse(await read('package.json'))
const errors = []

if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) {
  errors.push(`package version must be major.minor.patch, received "${pkg.version}"`)
}

if (process.env.GITHUB_REF_TYPE === 'tag') {
  const expected = `v${pkg.version}`
  if (process.env.GITHUB_REF_NAME !== expected) {
    errors.push(
      `tag "${process.env.GITHUB_REF_NAME}" does not match package version "${pkg.version}" (${expected} expected)`
    )
  }
}

if (pkg.scripts['package:win'] || pkg.scripts['release:win']) {
  errors.push('unsigned Windows packaging scripts must not be present')
}
if (pkg.build?.win?.azureSignOptions) {
  errors.push('Azure signing configuration must remain removed')
}
if (pkg.build?.publish?.[0]?.releaseType !== 'draft') {
  errors.push('GitHub releases must start as drafts until the Store submission is approved')
}

const storeConfig = await read('electron-builder.store.js')
if (
  /identityName:\s*['"]REPLACE_ME/.test(storeConfig) ||
  /publisher:\s*['"]CN=REPLACE_ME/.test(storeConfig) ||
  /publisherDisplayName:\s*['"]REPLACE_ME/.test(storeConfig)
) {
  errors.push('Microsoft Store identity placeholders remain in electron-builder.store.js')
}

const downloadPage = await read('docs/index.html')
if (!downloadPage.includes('https://apps.microsoft.com/detail/9PLK8DM59NLJ')) {
  errors.push('the download page must link to the Fanfare Reactions Store listing')
}
if (/Fanfare-Setup\.exe/.test(downloadPage)) {
  errors.push('the download page must not link to a stale, unsigned Windows installer')
}

const workflow = await read('.github/workflows/release.yml')
for (const expected of ['npm run package:store', 'npm run package:mac', 'upload-artifact@']) {
  if (!workflow.includes(expected)) {
    errors.push(`release workflow is missing "${expected}"`)
  }
}

if (errors.length > 0) {
  console.error('Release checks failed:')
  for (const error of errors) console.error(`- ${error}`)
  process.exitCode = 1
} else {
  console.log(`Release checks passed for v${pkg.version}`)
}
