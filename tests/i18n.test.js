const test=require('node:test')
const assert=require('node:assert/strict')
const {pickLanguage,textTranslator,languagePacks,uiLanguages,chatPageText}=require('../web/runtime/i18n')
const {chatPage}=require('../web/runtime/chat-page')
const {check}=require('../scripts/i18n.cjs')

test('every language file is valid and keeps the {} parts of each text',()=>{
  const {problems,report}=check()
  assert.deepEqual(problems,[])
  assert.ok(report.some(l=>l.startsWith('zh.json')))
  assert.equal(uiLanguages.en,'English')
  assert.equal(uiLanguages.zh,'简体中文')
  assert.ok(!chatPageText.en&&chatPageText.zh['New chat'])
  const en=languagePacks().en
  for(const s of ['chat','studio'])for(const [k,v] of Object.entries(en[s]))assert.equal(v,k)
})

test('the reader’s language is chosen from the languages there are files for',()=>{
  const have=['en','zh','pt-BR']
  assert.equal(pickLanguage('',['zh-CN','en'],have),'zh')
  assert.equal(pickLanguage('',['zh-TW'],have),'zh')
  assert.equal(pickLanguage('',['pt'],have),'pt-BR')
  assert.equal(pickLanguage('',['pt-br'],have),'pt-BR')
  assert.equal(pickLanguage('',['fr-FR','zh'],have),'zh')
  assert.equal(pickLanguage('',['en-GB','zh'],have),'en')
  assert.equal(pickLanguage('',['fr'],have),'en')
  assert.equal(pickLanguage('zh',['en'],have),'zh')
  assert.equal(pickLanguage('xx',['zh'],have),'zh')
})

test('texts with changing parts are translated, parts that are texts too, and whitespace kept',()=>{
  const t=textTranslator({'Close {} tab':'关闭 {} 标签页','Settings for {}':'{} 的设置','Settings for {} tools':'{} 工具设置','Chat input':'对话输入',
    'Version {} · published {}':'{2} 发布 · 版本 {1}','Copy':'复制','Empty':''})
  assert.equal(t('Close Sales tab'),'关闭 Sales 标签页')
  assert.equal(t('Settings for Chat input'),'对话输入 的设置')
  assert.equal(t('Settings for web tools'),'web 工具设置')
  assert.equal(t('Version 3 · published today'),'today 发布 · 版本 3')
  assert.equal(t('  Copy\n'),'  复制\n')
  assert.equal(t('Empty'),null)
  assert.equal(t('Something else'),null)
  assert.equal(t('42'),null)
  assert.equal(t.english('复制'),'Copy')
})

test('a chat page in a chosen language is written in it and carries only that language',()=>{
  const zh=chatPage('server','','Museum guide',['When do you open?'],['images','pdf'],{language:'zh'})
  assert.match(zh,/<html lang="zh">/)
  assert.ok(zh.includes('>新对话<')&&!zh.includes('>New chat<'))
  assert.ok(zh.includes('placeholder="消息"'))
  assert.ok(zh.includes('<button type="button" title="When do you open?">When do you open?</button>'),'starters keep their words')
  assert.ok(zh.includes('<b id="name" translate="no">Museum guide</b>'))
  const auto=chatPage('server','','Museum guide',[],['images'],{})
  assert.ok(auto.includes('>New chat<')&&auto.includes('var chatPageText={"zh":'))
  assert.ok(!chatPage('server','','G',[],['images'],{language:'en'}).includes('var chatPageText'))
  assert.ok(!chatPage('server','','G',[],['images'],{language:'xx'}).includes('lang="xx"'))
  const custom=chatPage('server','','G',[],['images'],{language:'zh',greeting:'How can I help?'})
  assert.ok(custom.includes('data-custom translate="no">How can I help?<'),'a greeting the designer wrote is kept')
})
