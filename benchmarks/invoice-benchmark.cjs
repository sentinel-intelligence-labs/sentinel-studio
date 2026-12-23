// Compare Studio's actual saved template with an upstream pure matching function.
// Run from the project root with node benchmarks/invoice-benchmark.cjs and the isolated Python environment described in README.
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),cp=require('node:child_process')
const {deploymentSpec}=require('../web/runtime/remote')
const rev='a405843f867291de310ca163324dd5f4f8d777bb'
const folder='.pilot-build/invoice-reference'
const context=vm.createContext({make:(type,x,y,props)=>({type,id:crypto.randomUUID(),name:type,...props})})
vm.runInContext(fs.readFileSync(require.resolve('../web/enterprise.js'),'utf8')+'\nthis.invoiceKit=enterpriseKits[4]',context)
const scenarios=[
 ['Clean',{}],['Within both limits',{billPrice:101}],['Dollar limit only',{poPrice:1000,billPrice:1008}],['Percentage limit only',{poPrice:10,billPrice:11}],['Both limits exceeded',{billPrice:111}],['Duplicate',{duplicate:true}],['Missing receipt',{received:null}],['Above received',{billed:14}],['Below received',{billed:8}],['Price and quantity',{billPrice:111,billed:20}]
].map(([name,delta])=>({name,ordered:10,received:10,billed:10,poPrice:100,billPrice:100,duplicate:false,...delta}))
async function run(){
 fs.mkdirSync(folder+'/src',{recursive:true})
 for(const [name,hash] of Object.entries({models:'179b321f3a868f86668668a987f6b0dc63072b655ac7ebdff4b36695048bc446',match:'f6fb6e8b4bb5bfa7df19e79fa14b9a869a2d6244033849cd52301c557ee3a289'})){
   const file=folder+'/src/'+name+'.py'
   const bytes=fs.existsSync(file)?fs.readFileSync(file):Buffer.from(await (await fetch('https://raw.githubusercontent.com/bwcaputo/phase1-three-way-match/'+rev+'/src/'+name+'.py')).arrayBuffer())
   if(crypto.createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Unexpected upstream revision')
   fs.writeFileSync(file,bytes)
 }
 const code="import sys, json\nsys.path.insert(0,'.pilot-build/invoice-reference')\nfrom src.models import LineItem, PurchaseOrder, GoodsReceipt, VendorInvoice\nfrom src.match import three_way_match\ndef line(q,p):\n return [LineItem(product_code='X',description='Widget',quantity=q,unit_price=p,line_total=q*p)]\nfor a in json.load(sys.stdin):\n common=dict(id=1,po_number='A1')\n vendor=dict(vendor_id=1,vendor_name='Sample')\n po=PurchaseOrder(**common,**vendor,order_date='2026-04-01',lines=line(a['ordered'],a['poPrice']),total=a['ordered']*a['poPrice'])\n gr=None if a['received'] is None else GoodsReceipt(**common,gr_number='R1',receipt_date='2026-04-01',lines=line(a['received'],0))\n total=a['billed']*a['billPrice']\n invoice=VendorInvoice(**common,**vendor,invoice_date='2026-04-02',invoice_number='I1',lines=line(a['billed'],a['billPrice']),total=total,untaxed_total=total)\n dup=[dict(name='I0',invoice_date='2026-04-01',amount_total=total,state='posted')] if a['duplicate'] else []\n print(three_way_match(po,gr,invoice,dup).recommended_action)\n"
 const refs=cp.execFileSync('.pilot-build/bench-env/Scripts/python.exe',['-I','-c',code],{input:JSON.stringify(scenarios),encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,PATH:process.env.PATH}}).trim().split(/\s+/)
 const report=['# Single-line invoice comparison','','Studio against the [upstream matching function](https://github.com/bwcaputo/phase1-three-way-match/blob/'+rev+'/src/match.py). Each run uses identical synthetic quantities and prices. This compares routing only. It excludes Odoo, document parsing and the hosted agent. All Studio drafts require human review.','','| Synthetic case | Upstream | Studio | Agreement |','|---|---|---|---|']
 let count=0
 for(const [i,a] of scenarios.entries()){
   const g=context.enterpriseGraph(context.invoiceKit)
   const values=context.invoiceMeasures(a)
   const tools=g.nodes.filter(n=>n.type==='tool')
   for(const t of tools)t.table=t.table.split('\n').filter(s=>s.startsWith('INV402')).map(s=>{const r=s.split(' | ');r[2]=values.shift();return r.join(' | ')}).join('\n')
   const step=await deploymentSpec(g).workflow.execute('INV402',new Map(),{signal:new AbortController().signal}).next()
   const state=step.value.draft.match(/Suggested routing · ([^.]+)/)[1]
   const same=refs[i]===({'Checks clear':'approve','Price review':'route_for_review','Hold for reconciliation':'block'})[state]
   if(same)count++
   report.push('| '+[a.name,refs[i],state,same?'Yes':'No'].join(' | ')+' |')
 }
 report.push('','Matched '+count+' of '+scenarios.length+' routing outcomes.')
 fs.writeFileSync('.pilot-build/invoice-comparison.md',report.join('\n'))
 console.log(report.slice(5).join('\n'))
 if(count!==scenarios.length)process.exitCode=1
}
run()
