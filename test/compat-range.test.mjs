// engines.dsh 必须和 npm 实际发布过的 DSH 版本对得上，并沿用 DSH 的 includePrerelease 判定。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import semver from 'semver'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const range = pkg.engines.dsh
const accepts = (version) => semver.satisfies(version, range, { includePrerelease: true })

// npm @deepseek-ai/dsh 在 0.2.0-rc.1 至 0.4.0-rc.1 之间发布过的全部版本（2026-12-27 查询）。
const PUBLISHED = [
  '0.2.0-rc.1', '0.2.0-rc.2',
  '0.2.1-alpha.1', '0.2.1-alpha.2', '0.2.1-alpha.3', '0.2.1-alpha.4', '0.2.1-alpha.5',
  '0.2.1-rc.1', '0.2.1-rc.2', '0.2.1-rc.3', '0.2.1-rc.4', '0.2.1-rc.5',
  '0.2.2-alpha.2', '0.2.2-alpha.3',
  '0.2.2-rc.1', '0.2.2-rc.2', '0.2.2-rc.3', '0.2.2-rc.4', '0.2.2-rc.5',
  '0.2.3-alpha.1', '0.2.3-alpha.2', '0.2.3-alpha.3', '0.2.3-alpha.4',
  '0.3.0-alpha.1', '0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5',
  '0.4.0-alpha.1', '0.4.0-alpha.2', '0.4.0-alpha.3', '0.4.0-rc.1',
]

test('engines.dsh 接受全部已发布的 DSH 0.2.0-rc.1→0.4.0-rc.1', () => {
  for (const version of PUBLISHED) assert.equal(accepts(version), true, version)
})

test('engines.dsh 覆盖 0.4.x 的后续版本，同时拒绝 0.1 与 0.5 的预发布', () => {
  for (const version of ['0.3.0', '0.3.1', '0.3.2-rc.1', '0.4.0', '0.4.1', '0.4.2-rc.1']) assert.equal(accepts(version), true, version)
  for (const version of ['0.1.7-rc.2', '0.5.0-0', '0.5.0-alpha.1', '0.5.0', '1.0.0']) assert.equal(accepts(version), false, version)
})
