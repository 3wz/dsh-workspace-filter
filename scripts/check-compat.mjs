// 按 DSH 的判定方式（semver.satisfies + includePrerelease）检查 engines.dsh 对 npm 已发布版本的覆盖。
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import semver from 'semver'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const range = pkg.engines?.dsh
if (typeof range !== 'string' || semver.validRange(range) === null) {
  console.error('package.json 的 engines.dsh 不是有效的 SemVer 范围：', range)
  process.exit(1)
}

const versions = JSON.parse(execSync('npm view @deepseek-ai/dsh versions --json', { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }))
const accepts = (version) => semver.satisfies(version, range, { includePrerelease: true })
const accepted = versions.filter(accepts)
console.log(`engines.dsh = ${range}`)
console.log(`npm @deepseek-ai/dsh 共 ${versions.length} 个发布版本，满足 engines.dsh 的 ${accepted.length} 个：`)
for (const version of versions) console.log(`${accepts(version) ? '✓' : '✗'} ${version}`)
if (!accepted.includes('0.2.0-rc.1')) {
  console.error('下界 0.2.0-rc.1 未被 engines.dsh 接受')
  process.exit(1)
}
