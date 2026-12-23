// 仅用于开发期截图：启动隐藏窗口，加载页面，点击第一条建议，截取运行中/完成状态。
// 用法：pnpm run capture
import { app, BrowserWindow, ipcMain } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { startMockAgentServer } from './mock-server'

app.disableHardwareAcceleration()

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function run(): Promise<void> {
  await app.whenReady()
  const dataDir = path.join(__dirname, '..', '.capture-data')
  fs.rmSync(dataDir, { recursive: true, force: true })
  fs.mkdirSync(dataDir, { recursive: true })
  const server = await startMockAgentServer({ dataDir })

  ipcMain.handle('app:info', () => ({
    agentBaseUrl: server.url,
    platform: process.platform,
    appVersion: '0.1.0',
    versions: {
      electron: process.versions.electron,
      node: process.versions.node,
      chrome: process.versions.chrome,
    },
  }))

  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    show: false,
    backgroundColor: '#f2eee6',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.webContents.setBackgroundThrottling(false)

  const outDir = path.join(__dirname, '..', 'screenshots')
  fs.mkdirSync(outDir, { recursive: true })

  await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  await sleep(1200)
  fs.writeFileSync(path.join(outDir, '01-welcome.png'), (await win.webContents.capturePage()).toPNG())

  // 模型设置弹窗
  await win.webContents.executeJavaScript("document.querySelector('.settings-btn').click(); true")
  await sleep(500)
  fs.writeFileSync(path.join(outDir, '01b-settings.png'), (await win.webContents.capturePage()).toPNG())
  await win.webContents.executeJavaScript("document.querySelector('.modal-close').click(); true")
  await sleep(300)

  await win.webContents.executeJavaScript("document.querySelectorAll('.suggestion')[0].click(); true")
  await sleep(2600)
  fs.writeFileSync(path.join(outDir, '02-running.png'), (await win.webContents.capturePage()).toPNG())

  // 等状态变成「已完成」再截图（最多 15 秒）
  for (let i = 0; i < 50; i++) {
    const st = await win.webContents.executeJavaScript(
      "document.querySelector('.status-pill')?.textContent || ''",
    )
    if (st && st !== '运行中') break
    await sleep(300)
  }
  await sleep(700)
  fs.writeFileSync(path.join(outDir, '03-done.png'), (await win.webContents.capturePage()).toPNG())

  // 滚到结果区再截一张
  await win.webContents.executeJavaScript(
    "document.querySelector('.content').scrollTo(0, document.querySelector('.content').scrollHeight); true",
  )
  await sleep(400)
  fs.writeFileSync(path.join(outDir, '04-done-bottom.png'), (await win.webContents.capturePage()).toPNG())

  // 回到顶部再截一张（避免隐藏窗口首帧缓存延迟）
  await win.webContents.executeJavaScript("document.querySelector('.content').scrollTo(0, 0); true")
  await sleep(500)
  fs.writeFileSync(path.join(outDir, '05-done-top.png'), (await win.webContents.capturePage()).toPNG())

  const info = await win.webContents.executeJavaScript(
    "JSON.stringify({ title: document.title, text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 500) })",
  )
  console.log('PAGE_INFO', info)

  await server.close()
  app.quit()
}

run().catch((err) => {
  console.error(err)
  app.exit(1)
})
