const test=require('node:test')
const assert=require('node:assert/strict')
const {set,holdout}=require('../scripts/quality-cases.cjs')
const all=[...set,...holdout]
const check=name=>all.find(([id])=>id===name)[2]

test('benchmark splits have unique names, prompts and no empty successes',()=>{
 assert.equal(set.length,18)
 assert.equal(holdout.length,8)
 for(const i of [0,1])assert.equal(new Set(all.map(c=>c[i])).size,all.length)
 for(const [name,,score] of all)assert.equal(score('',false,new Map()),false,name)
})

test('artifact checks reject a claimed result, wrong filenames and missing or extra data',()=>{
 const score=check('inventory-file')
 const valid='part,count\r\nA,6\r\nB,5\r\n'
 for(const [file,text,expected] of [
   ['totals.csv',valid,true],['source.csv',valid,false],['totals.csv','part,count\nA,6',false],
   ['totals.csv',valid+'C,7',false],['totals.csv','count\n6\n5',false]
 ])assert.equal(score(valid,false,new Map([[file,text]])),expected)
 const manifest=data=>check('manifest')('',false,new Map([['manifest.json',JSON.stringify(data)]]))
 assert.equal(manifest({paused:['Lee'],active:['Ada','Kim']}),true)
 assert.equal(manifest({paused:['Lee'],active:['Kim','Ada']}),false)
 assert.equal(manifest({paused:[],active:['Ada','Kim']}),false)
})
