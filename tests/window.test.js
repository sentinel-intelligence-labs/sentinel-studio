const test=require('node:test')
const assert=require('node:assert/strict')
const {appBrowser}=require('../backend/window')
const {load}=require('../backend/config')

test('Studio opens in its own window with the first Chromium browser found, on every system',()=>{
  const win={PROGRAMFILES:'C:\\Program Files','PROGRAMFILES(X86)':'C:\\Program Files (x86)',LOCALAPPDATA:'C:\\Users\\a\\AppData\\Local'}
  const edge='C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',chrome='C:\\Users\\a\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'
  assert.equal(appBrowser('win32',win,f=>f===edge),edge)
  // Chrome comes before Edge wherever it is installed.
  assert.equal(appBrowser('win32',win,f=>f===edge||f===chrome),chrome)
  assert.equal(appBrowser('darwin',{HOME:'/Users/a'},f=>f==='/Users/a/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'),'/Users/a/Applications/Brave Browser.app/Contents/MacOS/Brave Browser')
  assert.equal(appBrowser('linux',{PATH:'/usr/local/bin:/usr/bin'},f=>f==='/usr/bin/chromium'),'/usr/bin/chromium')
  // None installed: the default browser opens a tab.
  assert.equal(appBrowser('linux',{PATH:'/usr/bin'},()=>false),null)
})

test('the window setting is app unless set to browser',()=>{
  const before=process.env.STUDIO_WINDOW
  try{
    delete process.env.STUDIO_WINDOW
    assert.equal(load('missing.json').window,'app')
    process.env.STUDIO_WINDOW='browser'
    assert.equal(load('missing.json').window,'browser')
    process.env.STUDIO_WINDOW='tab'
    assert.throws(()=>load('missing.json'),/STUDIO_WINDOW must be one of app, browser/)
  }finally{if(before===undefined)delete process.env.STUDIO_WINDOW;else process.env.STUDIO_WINDOW=before}
})
