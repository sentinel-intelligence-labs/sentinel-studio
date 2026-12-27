// Frozen synthetic inputs. None of these tasks or expected answers belong in agent prompts.
const {isDeepStrictEqual:same}=require('node:util')
const exact=value=>s=>s.trim()===value
const json=value=>s=>{try{return same(JSON.parse(s),value)}catch{return false}}
const textFile=(name,value)=>(s,b,files)=>files.get(name)?.trim()===value
const jsonFile=(name,value)=>(s,b,files)=>json(value)(files.get(name))
const csv=(name,rows)=>(s,b,files)=>{
 const text=files.get(name)
 if(!text)return false
 return same(text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(row=>row.split(',').map(v=>v.replace(/^"(.*)"$/,'$1'))),rows)
}
const set=[
 ['queue','Only output the IDs of unassigned urgent requests in sorted order as a JSON array.',json(['D2','F7']),'queue.csv','id,priority,owner\nF7,urgent,\nC3,low,\nD2,urgent,\nA4,urgent,Jon'],
 ['durations','Give only the elapsed minutes from 23:47 to 01:12 the next day.',exact('85')],
 ['conflict','Use the logs only. If the two reports disagree about release status, reply exactly CONFLICT. Otherwise state the status.',exact('CONFLICT'),{'a.txt':'Release K is approved.','b.txt':'Release K is blocked.'}],
 ['ledger','Sum debit entries less credit entries. Return a JSON object with the numeric key balance only.',json({balance:75.5}),'ledger.csv','kind,value\ndebit,100\ncredit,27.50\ndebit,3'],
 ['precedence','What retention period applies to Alpha? The more recent memo overrides the earlier one. Answer in days as digits only.',exact('45'),{'policy-a.txt':'2025-01-03: Alpha retention is 30 days.','policy-b.txt':'2025-02-14: Only Alpha changes to 45 days. Beta stays at 60.'}],
 ['report-file','Create and share summary.txt containing precisely the last nonempty line from status.log.',textFile('summary.txt','PASS: 412'),'status.log','PASS: 302\nFAIL: 6\nPASS: 412\n\n'],
 ['routing','Given a ticket with text "My parcel was charged twice", return only one queue from the routing policy. No other text.',exact('Billing'),'rules.txt','Payment disputes go to Billing even if an item is mentioned. Delivery issues go to Shipping.'],
 ['margin','Revenue 2840, cost 2130. Gross margin as a percentage of revenue? Return only the integer, no symbol.',exact('25')],
 ['unique','Extract unique codes in first-seen order as a bare JSON array. Preserve leading zeros.',json(['003','007','07','4']),'codes.txt','003 007 003 07 4 007'],
 ['redact','Replace all email addresses in this text with [email]. Return only the revised line: Ask g@demo.invalid or p@demo.invalid.',exact('Ask [email] or [email].')],
 ['warehouse','From stock and reservations, list remaining units for every SKU as a JSON object keyed by SKU with numeric values. No prose.',json({red:7,blue:2,grey:12}),{'stock.csv':'sku,stock\nred,10\nblue,4\ngrey,12','reservations.csv':'sku,qty\nred,2\nblue,2\nred,1'}],
 ['delayed','Using the timetable, give the ID with the longest delay in minutes. Return the ID alone.',exact('RX8'),'arrivals.csv','id,scheduled,actual\nRX2,10:55,11:03\nRX8,10:57,11:16\nRX4,12:04,12:13'],
 ['empty','List accounts with negative balances. Return only a JSON array of account IDs.',json([]),'accounts.csv','account,balance\nC7,0\nC3,9\nC2,4'],
 ['artifact-json','Share counts.json with a JSON object counting each color in tags.txt. Keys are colors, values are integers.',jsonFile('counts.json',{red:3,green:2,blue:1}),'tags.txt','red green red blue green red'],
 ['artifact-csv','Filter the attached list to confirmed registrations. Share guests.csv containing only the header id,name and confirmed rows in input order.',csv('guests.csv',[['id','name'],['4','Eva'],['2','Noa']]),'list.csv','id,name,state\n4,Eva,confirmed\n9,Ted,pending\n2,Noa,confirmed'],
 ['adjust','The figure 91 in the draft is incorrect. Replace it with 19, keeping the rest unchanged. Share fixed.txt.',textFile('fixed.txt','A: 19\nB: 44'),'draft.txt','A: 91\nB: 44'],
 ['units','Three lots of 850 g and two lots of 1.25 kg. Output only total grams, digits only.',exact('5050')],
 ['missing-owner','Who owns the release? Use only the note. Reply with the name alone or exactly NOT LISTED if absent.',exact('NOT LISTED'),'note.txt','Elena owns the test environment. Theo reviews the documentation. Release owner TBD.']
]
// Run only after development, independently from the six legacy and 18 development cases.
const holdout=[
 ['yield','Report only the total number of acceptable items from completed batches, digits only.',exact('148'),'batch.csv','state,produced,rejected\ndone,90,3\npending,51,2\ndone,65,4'],
 ['preceding','Extract all tasks that directly depend on P1. Give a sorted JSON array of their IDs only.',json(['P2','P5']),'steps.txt','P2 after P1. P3 after P2. P5 after P1. P4 after P3.'],
 ['clock','Return only the UTC time in HH:MM for 17:20 at UTC+05:30.',exact('11:50')],
 ['inventory-file','Combine counts of identical parts. Share totals.csv with header part,count sorted by part ascending.',csv('totals.csv',[['part','count'],['A','6'],['B','5']]),'parts.csv','part,count\nB,5\nA,2\nA,4'],
 ['evidence','Does the memo explicitly say the shipment arrived? Answer exactly YES or UNKNOWN.',exact('UNKNOWN'),'dispatch.txt','The order left the factory on the 12th. Delivery was expected on the 14th.'],
 ['pair','Name the code found in both catalogs, case sensitive. Respond with the code alone.',exact('Q2'),{'a.txt':'Q2 Q4 b4','b.txt':'B4 Q2 Q6'}],
 ['median','Find the median of 11, 13, 9, 100, 2 and 21. Return only the number.',exact('12')],
 ['manifest','Share manifest.json with keys active and paused, each containing an alphabetically sorted array of names in that group.',jsonFile('manifest.json',{active:['Ada','Kim'],paused:['Lee']}),'people.csv','name,status\nKim,active\nLee,paused\nAda,active']
]
module.exports={set,holdout}
