// Windows launcher. This file lives beside server.mjs in the release directory.
import { networkInterfaces } from 'node:os'
import { createInterface } from 'node:readline/promises'
import { spawn } from 'node:child_process'
import { existsSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const major = Number(process.versions.node.split('.')[0])
if (major < 24) {
  console.error('请先安装 Node.js 24 或更新版本。')
  process.exit(1)
}
if (!existsSync(fileURLToPath(new URL('./server.mjs', import.meta.url))) || !existsSync(fileURLToPath(new URL('./bot.mjs', import.meta.url)))) {
  console.error('请完整解压运行包，保留 web 文件夹、server.mjs 和 bot.mjs。')
  process.exit(1)
}
const lan = process.argv.includes('--lan')
const local = 'http://127.0.0.1:3481'
async function existing() {
  try {
    const r = await fetch(local + '/health', { signal: AbortSignal.timeout(1500) })
    if (!r.ok) return false
    return (await r.json()).app === 'river-friends'
  } catch {
    return false
  }
}
function open() {
  if (process.platform === 'win32' && !process.argv.includes('--no-open')) {
    const proc = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', local], {
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    })
    proc.on('error', () => console.log('请在浏览器中打开 ' + local))
    proc.unref()
  }
}
const dir = process.env.RIVER_DATA || fileURLToPath(new URL('./data/', import.meta.url))
const flag = join(dir, 'stop.request')
if (process.argv.includes('--stop')) {
  if (!(await existing())) {
    console.log('本机游戏已经停止。')
    process.exit(0)
  }
  if (!existsSync(dir)) {
    console.error('请用正在运行的那份游戏目录中的停止脚本。')
    process.exit(1)
  }
  writeFileSync(flag, 'stop')
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 200))
    if (!(await existing())) {
      console.log('服务已停止，游戏记录已保留。')
      process.exit(0)
    }
  }
  console.error('未收到停止确认。请使用最初启动的目录，或在原窗口按 Ctrl+C。')
  process.exit(1)
}
if (await existing()) {
  if (lan) {
    console.log('当前游戏已启动。切换到局域网前，请先双击同目录内的“停止游戏”。')
    process.exit(1)
  }
  console.log('游戏已在本机运行，正在打开 ' + local)
  open()
} else {
  process.env.RIVER_HOST = '127.0.0.1'
  process.env.PORT = '3481'
  delete process.env.RIVER_LAN
  if (lan) {
    const entries = Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
      (addresses || [])
        .filter(
          (x) =>
            !x.internal &&
            x.family === 'IPv4' &&
            /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address)
        )
        .map((x) => ({ name, ip: x.address }))
    )
    if (!entries.length) {
      console.error('未找到局域网 IPv4 地址。请连接可信的 Wi-Fi 或使用本机模式。')
      process.exit(1)
    }
    console.log('局域网模式会让当前网络上的设备访问此游戏。仅在可信的私人网络使用。')
    console.log('本地 HTTP 不加密。请勿输入其他平台的密码或真实联系方式。')
    entries.forEach((entry, i) => console.log(i + 1 + ' · ' + entry.name + '  ' + entry.ip))
    const input = createInterface({ input: process.stdin, output: process.stdout })
    const index = (await input.question('输入要共享的网卡序号，按回车取消  ')).trim()
    input.close()
    if (!/^\d+$/.test(index) || !entries[Number(index) - 1]) {
      console.log('未开启局域网。')
      process.exit(0)
    }
    process.env.RIVER_LAN = entries[Number(index) - 1].ip
  }
  console.log('保留此窗口即可继续游戏。按 Ctrl+C 关闭。')
  mkdirSync(dir, { recursive: true })
  if (existsSync(flag)) unlinkSync(flag)
  await import('./server.mjs')
  setInterval(() => {
    if (!existsSync(flag)) return
    try {
      unlinkSync(flag)
    } catch {}
    process.emit('SIGINT')
  }, 450).unref()
  for (let i = 0; i < 25; i++) {
    if (await existing()) {
      open()
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 160))
  }
}
