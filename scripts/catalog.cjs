// Fills in the sha256 of every catalog item whose file is in this repository, and checks each file opens
// in Studio. Run it after adding or changing an item: node scripts/catalog.cjs
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const root=path.join(__dirname,'..'),indexFile=path.join(root,'catalog','index.json')
const index=JSON.parse(fs.readFileSync(indexFile,'utf8'))
const createWorkflow=require('../web/runtime/engine')
let changed=0
for(const item of index.items){
 if(/^https?:/i.test(item.url))continue
 const file=path.join(root,'catalog',item.url)
 const data=fs.readFileSync(file)
 if(data.includes(13))throw Error(item.url+' has Windows line endings. Save it with LF line endings, as GitHub serves it.')
 if(item.kind==='tool'){const c=JSON.parse(data);for(const t of c.sentinelToolPack===1?c.tools:[c])createWorkflow.toolManifest(t)}
 if(item.kind==='template'&&JSON.parse(data).studioTemplate!==1)throw Error(item.url+' is not a Studio template.')
 const hash=crypto.createHash('sha256').update(data).digest('hex')
 if(item.sha256!==hash){item.sha256=hash;changed++}
}
fs.writeFileSync(indexFile,JSON.stringify(index,null,1)+'\n')
console.log(index.items.length+' items, '+changed+' hash'+(changed===1?'':'es')+' updated.')
