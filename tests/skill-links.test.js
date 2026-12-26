const test=require('node:test')
const assert=require('node:assert/strict')
const {skillLinks}=require('../web/runtime/skill-links')

// A small web: each address answers with its text; anything else is unexpected. Every read refuses redirects.
function web(pages,seen=[]){
 return async(url,options)=>{
   assert.equal(options.noRedirect,true)
   seen.push([url,options.headers?.Authorization])
   if(typeof pages[url]==='function')return pages[url]()
   if(pages[url]===undefined)throw Error('Unexpected '+url)
   return {data:Buffer.from(pages[url])}
 }
}
const skill=(name,description)=>'---\nname: '+name+'\ndescription: >\n  '+description+'\n---\nSteps for '+name+'.'

test('a skill file link becomes a skill to add, without its front matter; GitHub file links read the raw file',async()=>{
 const open=skillLinks({read:web({'https://raw.githubusercontent.com/org/repo/main/review/SKILL.md':skill('review','Review notes')})})
 assert.deepEqual(await open('https://github.com/org/repo/blob/main/review/SKILL.md'),
   {skill:{name:'review',description:'Review notes',guide:'Steps for review.',url:'https://raw.githubusercontent.com/org/repo/main/review/SKILL.md'}})
})

test('a link that is not a skill, or not a public HTTPS link, says why',async()=>{
 const open=skillLinks({read:web({'https://example.org/page/SKILL.md':'<html>','https://example.org/plain/SKILL.md':'Just text'})})
 await assert.rejects(open('https://example.org/page/SKILL.md'),/Markdown skill/)
 await assert.rejects(open('https://example.org/plain/SKILL.md'),/name in its front matter/)
 await assert.rejects(open('http://example.org/SKILL.md'),/public HTTPS link/)
 await assert.rejects(open('https://example.org/SKILL.md?token=1'),/public HTTPS link/)
 await assert.rejects(open('not a link'),/Paste a link/)
})

test('a GitHub folder and a JSON index list the skills they hold to pick from',async()=>{
 const open=skillLinks({read:web({
   'https://skills.example.org/index.json':JSON.stringify({skills:[{name:'excel-charts',description:'Excel workbooks with native charts',path:'excel/SKILL.md'},{name:'bad',url:'http://insecure.example/SKILL.md'}]}),
   'https://api.github.com/repos/team/skills':'{"default_branch":"main"}',
   'https://api.github.com/repos/team/skills/git/trees/main?recursive=1':JSON.stringify({tree:[{type:'blob',path:'finance/returns/SKILL.md'},{type:'blob',path:'README.md'},{type:'blob',path:'broken/SKILL.md'}]}),
   'https://raw.githubusercontent.com/team/skills/main/finance/returns/SKILL.md':skill('stock-returns','Compute daily returns and correlations'),
   'https://raw.githubusercontent.com/team/skills/main/broken/SKILL.md':'<html>'
 })})
 assert.deepEqual(await open('https://skills.example.org/index.json'),{skills:[{name:'excel-charts',description:'Excel workbooks with native charts',url:'https://skills.example.org/excel/SKILL.md'}]})
 assert.deepEqual(await open('https://github.com/team/skills'),{skills:[{name:'stock-returns',description:'Compute daily returns and correlations',url:'https://raw.githubusercontent.com/team/skills/main/finance/returns/SKILL.md'}]})
})

test('a GitHub token goes only to the GitHub API, and the limit without one is explained',async()=>{
 const seen=[]
 const read=web({'https://api.github.com/repos/team/skills':()=>{throw Error('api.github.com answered 403: the page needs a sign-in or blocks automated readers.')}},seen)
 await assert.rejects(skillLinks({read})('https://github.com/team/skills'),/limit of 60 requests an hour without a token.*Keys & connections/)
 assert.equal(seen[0][1],undefined)
 await assert.rejects(skillLinks({read,github:'ghp_example_token'})('https://github.com/team/skills'),/Check that the GitHub token is valid/)
 assert.equal(seen.at(-1)[1],'Bearer ghp_example_token')
})
