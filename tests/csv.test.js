const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
// parseCsv is a browser global in workspace.js; load just that function.
const source=fs.readFileSync(path.join(__dirname,'..','web','workspace.js'),'utf8').replace(/\r\n/g,'\n')
const start=source.indexOf('function parseCsv(')
const parseCsv=new Function(source.slice(start,source.indexOf('\n}\n',start)+2)+'\nreturn parseCsv')()

test('test case CSV handles quotes, commas, line breaks and Windows endings',()=>{
 assert.deepEqual(parseCsv('input,expected,check\r\n"Hi, there","He said ""yes""",Contains\r\n"Two\nlines",,AI judge'),
   [['input','expected','check'],['Hi, there','He said "yes"','Contains'],['Two\nlines','','AI judge']])
 assert.deepEqual(parseCsv('a,b\n'),[['a','b']])
 assert.deepEqual(parseCsv(''),[])
})
