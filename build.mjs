// 把 src/logic.js 内联进 src/client.js，生成可直接由 DSH 客户端模块加载器执行的 client.js。
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const logic = readFileSync(join(root, 'src', 'logic.js'), 'utf8')
  .replace(/\r\n?/g, '\n')
  .replace(/^export\s+/gm, '')
  .trimEnd()
const template = readFileSync(join(root, 'src', 'client.js'), 'utf8').replace(/\r\n?/g, '\n')
const marker = '    /*__LOGIC__*/'
if (!template.includes(marker)) throw new Error('src/client.js 缺少 /*__LOGIC__*/ 占位')

const inlined = logic.split('\n').map((line) => (line.length > 0 ? '    ' + line : line)).join('\n')
const output = template.replace(marker, () => inlined)
writeFileSync(join(root, 'client.js'), output, 'utf8')
console.log('client.js 已生成：' + output.length + ' 字符')
