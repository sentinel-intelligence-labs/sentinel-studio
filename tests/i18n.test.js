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
  const en=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'..','web','i18n','en.json'),'utf8'))
  for(const s of ['chat','studio','answers'])for(const [k,v] of Object.entries(en[s]))assert.equal(v,k)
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
  assert.equal(t('Best model · Copy · 3 left'),'Best model · 复制 · 3 left','a line made of parts is translated part by part')
  assert.equal(t('One · Two'),null)
  assert.equal(t('GPU · Close Sales tab'),'GPU · 关闭 Sales 标签页')
  assert.equal(t('Close A · B tab'),'关闭 A · B 标签页','a name with a separator in it still fits')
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

test('every text Studio shows is in en.json, so every language file gets it',()=>{
  const {missing}=require('../scripts/i18n.cjs')
  assert.deepEqual(missing(),[],'add these texts to web/i18n/en.json, then run node scripts/i18n.cjs update')
})

test('the check finds texts in messages, pages, errors and the library, and passes over code and names',t=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{missing}=require('../scripts/i18n.cjs')
  const read=(as,code)=>{
    const real=fs.readFileSync
    t.mock.method(fs,'readFileSync',(file,...rest)=>path.resolve(String(file))===path.resolve(__dirname,'..',as)?code:real(file,...rest))
    try{return missing([as]).map(m=>m.section+': '+m.text)}finally{t.mock.restoreAll()}
  }
  assert.deepEqual(read('web/app.js',"function f(){if(x)return toast('Zebra '+name+' is lost.')}"),['studio: Zebra {} is lost.'])
  assert.deepEqual(read('web/app.js',"box.innerHTML='<p title=\"Zebra help\">Find <b>'+esc(n)+'</b> zebras now.</p><input placeholder=\"Zebra name\">'").sort(),['studio: Find {} zebras now.','studio: Zebra help','studio: Zebra name'])
  assert.deepEqual(read('web/runtime/agent-server.js',"return {error:'Zebra not found.'}"),['chat: Zebra not found.'],'the chat page needs it')
  assert.deepEqual(read('web/runtime/engine.js',"const instructions='Tell the model about zebras.';throw Error('Zebra missing.')"),['studio: Zebra missing.'],'what only a model reads stays English')
  assert.deepEqual(read('web/app.js',"toast('Attach '+name+' to the zebra.')"),['studio: Attach {} to the zebra.'],'an entry such as "Attach {}" does not cover it')
  assert.deepEqual(read('web/app.js',"fetch('/zebra');const a='zebra-id',s='<span class=\"zebra\">'+x+'</span>'"),[])
})

test('texts are read from the code with {} for each part that is filled in',()=>{
  const {scan,ELEMENT}=require('../scripts/i18n-scan.cjs')
  const read=code=>[...new Set(scan('x='+code).map(t=>t.text.replaceAll(ELEMENT,'{}')))].filter(Boolean)
  assert.deepEqual(read("'Could not open '+name+'.'"),['Could not open {}.'])
  assert.deepEqual(read('`Use up to ${limit(a,{b:1})} files.`'),['Use up to {} files.'])
  assert.deepEqual(read("n+(n===1?' file':' files')+' added'"),['{} file added','{} files added'])
  assert.deepEqual(read("a?'One':b?'Two':'Three'"),['One','Two','Three'])
  assert.deepEqual(read("'<p>Follow <a href=\"x\">SETUP.md</a> to start.</p>'"),['SETUP.md','Follow {} to start.'])
  assert.deepEqual(read("'No '+x.replace(/[)'+]/g,'')+' here'"),['{}','No {} here'])
  assert.deepEqual(scan("// 'not this'\nif(a==='b')return 'Say '+name").map(t=>t.text).filter(t=>/ /.test(t)),['Say {}'])
})

test('chat apps, the website widget and sign-in pages speak the reader’s language',()=>{
  const {acceptedLanguages,wordsFor}=require('../web/runtime/i18n'),{chatWords}=require('../web/runtime/channels'),{chatWidget}=require('../web/runtime/remote')
  assert.deepEqual(acceptedLanguages('en;q=0.5, zh-CN, fr;q=0.8'),['zh-CN','fr','en'])
  assert.deepEqual(acceptedLanguages(undefined),[])
  const packs={zh:{'Started {}.':'已开始 {}。'}}
  assert.equal(wordsFor(packs,'',['zh-CN','en'])('Started A.'),'已开始 A。')
  assert.equal(wordsFor(packs,'',['fr'])('Started A.'),'Started A.')
  assert.equal(wordsFor(packs,'en',['zh'])('Started A.'),'Started A.','a chosen language wins')
  assert.equal(wordsFor(packs,'',['zh'])('Something else.'),'Something else.')
  assert.equal(chatWords('',['zh-hans'])('Started a new conversation.'),chatPageText.zh['Started a new conversation.'])
  assert.equal(chatWords('zh',[])('Started a new conversation.'),chatPageText.zh['Started a new conversation.'])
  assert.equal(chatWords('',[])('Started a new conversation.'),'Started a new conversation.')
  const {studioWords}=require('../web/runtime/i18n')
  assert.equal(studioWords('zh-CN,en;q=0.5')('Connected'),languagePacks().zh.studio.Connected||chatPageText.zh.Connected)
  assert.equal(studioWords('en')('Connected'),'Connected')
  assert.ok(chatWidget().includes(chatPageText.zh.Send),'without a chosen language the widget carries every one')
  assert.ok(!chatWidget({language:'en'}).includes(chatPageText.zh.Send))
})

test('sentences stay whole: several are translated one by one, and a changing part does not reach into the next',()=>{
  const t=textTranslator({'Saved.':'已保存。','Could not open {}.':'无法打开 {}。','Files stay in {}.':'文件保存在 {}。','Follow {} to start {}.':'要启动 {2}，请按照 {1} 操作。'})
  assert.equal(t('Could not open a.pdf. Saved.'),'无法打开 a.pdf。已保存。')
  assert.equal(t('Could not open a.pdf. Unknown words.'),'无法打开 a.pdf. Unknown words。','a whole text that fits is better than none')
  assert.equal(t('Saved. Unknown words.'),null,'never half in one language')
  assert.equal(t.entry('Follow {} to start {}.'),'要启动 {2}，请按照 {1} 操作。')
  assert.equal(t.entry('Follow SETUP.md to start Node.'),null)
  assert.equal(t.entry('constructor'),null)
})

test('the chat page has the names tools and steps start with',()=>{
  const engine=require('../web/runtime/engine'),names=engine.toolModules().flatMap(m=>Object.keys((typeof m==='function'?m({}):m).tools||{}))
  assert.ok(names.includes('Table'),names.join())
  for(const n of [...names,'Weather','Agent','Skills','Code step','Web research','News search','Paper search','Table lookup','Knowledge base','Human approval'])assert.ok(chatPageText.zh[n],n)
})

test('names in a row are translated one by one, with the separators of the language',()=>{
  const t=textTranslator({'Uses {}.':'使用{}。',Weather:'天气',Table:'表格','CSV or Excel files':'CSV 或 Excel 文件',', ':'、',' and ':'和',' or ':'或'})
  assert.equal(t('Uses Weather, CSV or Excel files and Table.'),'使用天气、CSV 或 Excel 文件和表格。')
  assert.equal(t('Uses Weather, Zebra.'),'使用Weather, Zebra。','never half in one language')
  assert.equal(t('Weather and Zebra'),null)
})

test('Studio has the chat page’s words too',()=>{
  const {studioPacks}=require('../web/runtime/i18n'),both=studioPacks().zh,{chat,studio}=languagePacks().zh
  for(const k of Object.keys(chat))assert.equal(both[k],studio[k]||chat[k])
  assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname,'..','server.js'),'utf8'),/packs=i18n\.studioPacks\(\)/)
})

// The answers Studio's own blocks write, from real runs. Only names, dates' zones and values may stay in English.
const inChinese=text=>textTranslator(chatPageText.zh).answer(text)
const left=(text,given)=>inChinese(text).replace(given,'').match(/[A-Za-z]{2,}.*/g)||[]
async function toolAnswer(value,question,data={}){
  const createWorkflow=require('../web/runtime/engine')
  const flow=createWorkflow({nodes:[{id:'i',type:'input',name:'Input'},{id:'a',type:'agent',name:'Agent',model:'Local search'},{id:'o',type:'output',name:'Output'},{id:'t',type:'tool',name:value,value,...data}],edges:[['i','a'],['a','o'],['t','a']]})
  return (await flow.execute(question,new Map(),{signal:new AbortController().signal,generate:async r=>r.passages}).next()).value.answer
}
test('answers from the built-in tools are in the reader’s language, with dates written its way',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-21T10:44:00Z')})
  const day=i=>new Date(Date.UTC(2026,11,21+i)).toISOString().slice(0,10),many=f=>Array.from({length:16},(_,i)=>f(i))
  t.mock.method(global,'fetch',async url=>{
    const u=new URL(url)
    if(u.hostname==='api.frankfurter.dev')return Response.json({date:'2025-01-03',rates:{EUR:0.9}})
    if(u.hostname==='geocoding-api.open-meteo.com')return Response.json(u.searchParams.get('name')==='Nowhere'?{}:{results:[{name:'Bristol',country:'United Kingdom',country_code:'GB',latitude:51,longitude:-2},{name:'Bristol',admin1:'Tennessee',country:'United States',country_code:'US',latitude:36,longitude:-82}]})
    return Response.json({current:{time:'2026-12-21T10:30',temperature_2m:8,apparent_temperature:3,relative_humidity_2m:80,wind_speed_10m:13,weather_code:61},
      daily:{time:many(day),weather_code:many(i=>[0,1,2,3,45,48,51,53,55,56,61,63,65,95,96,86][i]),temperature_2m_min:many(i=>i-3),temperature_2m_max:many(i=>i+5),precipitation_probability_max:many(i=>i*5),precipitation_sum:many(i=>i/2),wind_speed_10m_max:many(()=>20),uv_index_max:many(()=>2)}})
  })
  const table='Product,Month,Units\nWidget,Jan,5\nWidget,Feb,7\nGadget,Jan,9'
  const given=/Studio|sqrt|round|avg|Bristol|United Kingdom|United States|Tennessee|Open-Meteo|UK|GMT|UTC|USD|EUR|GBP|Tokyo|New York|Nowhere|Units|Product|Month|Widget|Gadget|Jan|Feb|BTC|[A-Z]{3}(?=, |？)|km|kg|100 USD to|“[^”]*”/g
  for(const [value,questions,data] of [
    ['Weather',['Weather in Bristol for the next 7 days','Weather in Bristol','Weather in Bristol this weekend','Weather in Nowhere','weather yesterday in Bristol']],
    ['Calculator',['what is the capital of France','3 4','1/0','5 km to kg','(3 + 4','What is 15% of 240?']],
    ['Date and time',['What time is it in Tokyo?','How many days until 25 December?','90 days from today','3 months after 2027-01-31','60 days before 30 June 2027','days between 1976-07-04 and today','What day is 1 January 2030?']],
    ['Currency',['100 USD to EUR on 2025-01-04','100 USD','100 BTC to EUR','100 USD to EUR']],
    ['Table',['average Units','total Units by Product','highest Units','lowest Units where Product is Widget','count rows where Month is Jan','list Product','Units over 6','median Units','total Units where Product is Zebra'],{table}]
  ])for(const question of questions){
    const answer=await toolAnswer(value,question,data),said=inChinese(answer)
    assert.deepEqual(left(answer,given),[],value+': '+question+'\n'+answer+'\n→ '+said)
    assert.match(said,/[\u4e00-\u9fff]|=/,question)
    assert.doesNotMatch(said,/undefined|\{\d*\}/)
  }
  assert.equal(inChinese('Tokyo: Mon, 21 Dec 2026, 19:44 GMT+9'),'Tokyo：2026年12月21日周一 19:44 GMT+9')
  assert.equal(inChinese('Friday, 1 January 2027 plus 90 days = Thursday, 1 April 2027'),'2027年1月1日星期五 加 90 天 = 2027年4月1日星期四')
})

test('a report’s own headings and lines are translated, and what a model or a person wrote keeps its words',()=>{
  const t=inChinese
  assert.equal(t('# Invoice check · INV401\n\n5 for review · 1 matched · 3 specialists\n\n## Items to resolve\n\nRecorded 8 · Expected <=0 · 8 above the limit\nSource · Order log'),
    '# Invoice check · INV401\n\n5 项待审核 · 1 项相符 · 3 位专员\n\n## 待处理事项\n\n记录值 8 · 预期 <=0 · 高于限值 8\n来源 · Order log')
  assert.equal(t('It rose [1].\n\n## Sources\n\n3 papers from OpenAlex. Based on indexed titles and available abstract text. Verify claims against the full papers.'),
    'It rose [1].\n\n## 来源\n\n3 篇论文，来自 OpenAlex。依据索引中的标题和可用的摘要。请对照论文全文核实结论。')
  assert.equal(t('**Unverified sources.** Missing numbered citations.'),'**来源未经核实。** 缺少带编号的引用。')
  assert.equal(t('Today (Mon 21 Dec): 2 to 9 °C, light rain, 60% chance of precipitation (1.2 mm), UV 1 [Open-Meteo]'),'今天（12月21日周一）：2 至 9 °C、小雨、降水概率 60%（1.2 毫米）、紫外线指数 1 [Open-Meteo]')
  for(const words of ['## Core values','rain','Today','Average hours','Wind power is cheap.','Today: sunny, mild and dry','Total revenue: 5','Note: the source is old','Our values are in rows.','| Today | rain |','```\nEvidence\n```','Sources of error · Many','Made in Italy','2 plus 3 is 5'])assert.equal(t(words),words)
  assert.equal(t('No matching row.'),chatPageText.zh['No matching row.'],'a whole answer that is a text of the page')
  assert.equal(textTranslator({A:'B'}).answer('Evidence'),'Evidence','a language without these lines')
  // Chat apps get them too.
  const {chatWords}=require('../web/runtime/channels')
  assert.equal(chatWords('zh',[]).answer('Evidence'),'依据')
  assert.equal(chatWords('',['en']).answer('Evidence'),'Evidence')
})

test('names people type are not translated, although they look like Studio’s own texts',()=>{
  const own=['Museum guide','Knowledge base','Search papers'],t=textTranslator({'{} guide':'{}指南','Knowledge base':'知识库','Delete {}':'删除 {}','Copy':'复制'},x=>own.includes(x))
  assert.equal(t('Museum guide'),null)
  assert.equal(t('Museum guide · Copy'),'Museum guide · 复制')
  assert.equal(t('Knowledge base'),'知识库','a default name is Studio’s own')
  assert.equal(t('Delete Museum guide'),'删除 Museum guide')
  assert.equal(t('Setup guide'),'Setup指南')
})

test('adding a language takes its files only: no code names one',()=>{
  const fs=require('node:fs'),path=require('node:path'),root=path.join(__dirname,'..'),codes=Object.keys(uiLanguages).filter(c=>c!=='en')
  for(const dir of ['web','web/runtime'])for(const f of fs.readdirSync(path.join(root,dir)).filter(f=>f.endsWith('.js'))){
    const code=fs.readFileSync(path.join(root,dir,f),'utf8')
    for(const c of codes)assert.ok(!new RegExp('Studio-guide\\.'+c+'|README\\.'+c+'|studioLanguage\\.code===[\'"]'+c).test(code),dir+'/'+f+' names '+c)
  }
  // Each language file names its own guide, and the guide is there.
  for(const [code,pack] of Object.entries(languagePacks()).filter(([c])=>c!=='en')){
    const guide=pack.studio['docs/Studio-guide.md']
    if(guide)assert.ok(fs.existsSync(path.join(root,guide)),code+': '+guide)
  }
})
