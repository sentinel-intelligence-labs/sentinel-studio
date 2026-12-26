// Reads connected knowledge sources for the desktop edition: a folder on this computer (including
// OneDrive, Google Drive or Dropbox folders synced to it) or web pages. Text files and pages come back
// as text; PDF, Office files and images come back as base64 for the browser's document readers and OCR.
const fs=require('node:fs'),path=require('node:path')

const textTypes=new Set(['.txt','.md','.markdown','.csv','.tsv','.json'])
const documentTypes=new Set(['.pdf','.docx','.xlsx','.pptx','.png','.jpg','.jpeg','.webp','.bmp','.tif','.tiff'])
const pageTypes=new Set(['.html','.htm'])
const skipFolders=new Set(['node_modules','$recycle.bin','system volume information','__pycache__'])
const limits={files:300,fileBytes:10e6,totalBytes:40e6,depth:6,pageBytes:5e6,pages:25}

function decode(s){
  const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',hellip:'…',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',copy:'©'}
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>{
    if(e[0]==='#'){const code=e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):Number(e.slice(1));return code>0&&code<0x110000?String.fromCodePoint(code):m}
    return named[e.toLowerCase()]??m
  })
}
// Readable text from an HTML page: main content when marked, block elements as paragraphs, no scripts or menus.
function htmlText(html){
  let s=String(html).replace(/<!--[\s\S]*?-->/g,'')
  const title=decode((s.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'').replace(/\s+/g,' ').trim())
  s=s.replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi,'')
  const main=s.match(/<main\b[\s\S]*?<\/main>/i)?.[0]||s.match(/<article\b[\s\S]*?<\/article>/i)?.[0]
  if(main)s=main
  s=s.replace(/<(nav|footer|aside|form)\b[\s\S]*?<\/\1>/gi,'')
  s=s.replace(/<br\s*\/?>/gi,'\n').replace(/<li\b[^>]*>/gi,'\n\n- ').replace(/<(h[1-6])\b[^>]*>/gi,'\n\n').replace(/<\/(p|div|section|article|h[1-6]|ul|ol|table|tr|blockquote|pre|dl|dd|dt|header|main)>/gi,'\n\n').replace(/<\/t[dh]>/gi,' | ').replace(/<\/(a|button|label)>/gi,'$& ')
  s=decode(s.replace(/<[^>]+>/g,''))
  s=s.split('\n').map(l=>l.replace(/[ \t\u00a0]+/g,' ').trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim()
  return {title,text:s}
}
function pageLinks(html,base){
  const out=new Set()
  for(const m of String(html).matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#]+)/gi)){
    try{const u=new URL(decode(m[1]),base);u.hash='';out.add(u.href)}catch{}
  }
  return [...out]
}

async function readFolder(dir,signal){
  if(typeof dir!=='string'||!path.isAbsolute(dir.trim()))throw Error('Enter the full folder path, for example C:\\Users\\you\\OneDrive\\Policies.')
  dir=path.resolve(dir.trim())
  let stat
  try{stat=fs.statSync(dir)}catch{throw Error('Folder not found: '+dir)}
  if(!stat.isDirectory())throw Error('Choose a folder, not a file.')
  const files=[],skipped=[]
  let total=0
  function walk(folder,depth){
    let entries
    try{entries=fs.readdirSync(folder,{withFileTypes:true})}catch{skipped.push(path.relative(dir,folder)||'.');return}
    entries.sort((a,b)=>a.name.localeCompare(b.name))
    for(const e of entries){
      signal?.throwIfAborted()
      if(e.name.startsWith('.')||e.name.startsWith('~$'))continue
      const full=path.join(folder,e.name),rel=path.relative(dir,full).split(path.sep).join('/')
      if(e.isDirectory()){if(depth<limits.depth&&!skipFolders.has(e.name.toLowerCase()))walk(full,depth+1);continue}
      if(!e.isFile())continue
      const ext=path.extname(e.name).toLowerCase()
      if(!textTypes.has(ext)&&!documentTypes.has(ext)&&!pageTypes.has(ext))continue
      const size=fs.statSync(full).size
      if(files.length>=limits.files||size>limits.fileBytes||total+size>limits.totalBytes){skipped.push(rel);continue}
      total+=size
      const bytes=fs.readFileSync(full)
      files.push(documentTypes.has(ext)?{name:rel,data:bytes.toString('base64')}:{name:rel,text:pageTypes.has(ext)?htmlText(bytes.toString('utf8')).text:bytes.toString('utf8')})
    }
  }
  walk(dir,0)
  return {files,skipped}
}

// Fetches one page, or up to `pages` pages under the same address, following links on the site.
async function readPages(start,pages=1,signal,fetcher=fetch){
  let first
  try{first=new URL(start)}catch{throw Error('Enter a full web address starting with https://')}
  if(!['http:','https:'].includes(first.protocol)||first.username||first.password)throw Error('Enter a full web address starting with https://')
  pages=Math.max(1,Math.min(limits.pages,Number(pages)||1))
  const scope=first.origin+first.pathname.replace(/[^/]*$/,'')
  const queue=[first.href],seen=new Set(queue),files=[],skipped=[]
  while(queue.length&&files.length<pages){
    signal?.throwIfAborted()
    const url=queue.shift()
    let response
    try{response=await fetcher(url,{redirect:'follow',signal:AbortSignal.any([AbortSignal.timeout(20000),...(signal?[signal]:[])]),headers:{'User-Agent':'SentinelStudio/1 (knowledge sync)',Accept:'text/html,text/plain,text/markdown,application/pdf;q=0.9,*/*;q=0.1'}})}
    catch(e){if(signal?.aborted)throw e;if(url===first.href)throw Error('Could not reach '+first.host+'.');skipped.push(url);continue}
    if(!response.ok){if(url===first.href)throw Error(first.host+' answered '+response.status+'.');skipped.push(url);continue}
    const type=(response.headers.get('content-type')||'').toLowerCase()
    const length=Number(response.headers.get('content-length')||0)
    if(length>limits.pageBytes){skipped.push(url);continue}
    const bytes=Buffer.from(await response.arrayBuffer())
    if(bytes.length>limits.pageBytes){skipped.push(url);continue}
    const final=new URL(response.url||url),name=(final.host+final.pathname).replace(/[\[\]]/g,'').slice(0,120)
    if(type.includes('application/pdf'))files.push({name:name.endsWith('.pdf')?name:name+'.pdf',url:final.href,data:bytes.toString('base64')})
    else if(type.includes('html')){
      const html=bytes.toString('utf8'),{title,text}=htmlText(html)
      if(text)files.push({name,url:final.href,title,text})
      for(const link of pageLinks(html,final.href)){
        if(seen.size>=200)break
        if(link.startsWith(scope)&&!seen.has(link)&&!/\.(png|jpe?g|gif|svg|webp|zip|exe|mp4|mp3|css|js)(\?|$)/i.test(link)){seen.add(link);queue.push(link)}
      }
    }else if(type.startsWith('text/')||!type)files.push({name,url:final.href,text:bytes.toString('utf8')})
    else skipped.push(url)
  }
  if(!files.length)throw Error('No readable text at '+first.host+'.')
  return {files,skipped}
}

// The system's own folder picker, so nobody has to type a path: Windows Forms through PowerShell, AppleScript on
// macOS, zenity or kdialog on Linux. Resolves to the chosen path, or null when the person cancels. Tests pass
// their own programs as pickers.
function pickFolder(signal,pickers){
  const {execFile}=require('node:child_process')
  const tools=pickers||(process.platform==='win32'?[['powershell.exe',['-NoProfile','-NonInteractive','-STA','-Command',
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -AssemblyName System.Windows.Forms;$o=New-Object System.Windows.Forms.Form -Property @{TopMost=$true};$d=New-Object System.Windows.Forms.FolderBrowserDialog;$d.ShowNewFolderButton=$false;if($d.ShowDialog($o) -eq 'OK'){[Console]::Out.Write($d.SelectedPath)}"]]]
    :process.platform==='darwin'?[['/usr/bin/osascript',['-e','POSIX path of (choose folder)']]]
    :[['zenity',['--file-selection','--directory']],['kdialog',['--getexistingdirectory']]])
  const attempt=i=>new Promise((resolve,reject)=>{
    if(i>=tools.length)return reject(Error('No folder picker on this computer. Type the folder path instead.'))
    const [file,args]=tools[i]
    execFile(file,args,{signal,windowsHide:false,timeout:600000,encoding:'utf8'},(e,out)=>{
      const chosen=String(out||'').trim()
      if(chosen)return resolve(chosen)
      if(e?.code==='ENOENT')return resolve(attempt(i+1))
      if(signal?.aborted)return reject(Error('Stopped.'))
      resolve(null)
    })
  })
  return attempt(0)
}
module.exports={readFolder,readPages,pickFolder,htmlText,limits}
