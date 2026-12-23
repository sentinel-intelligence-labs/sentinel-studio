const fs=require('node:fs')

// Reads the metadata block at the start of a GGUF model file. Only numbers, booleans and short strings are kept:
// the tokenizer arrays are skipped. Used to show the trained context and estimate memory before loading.
function readMeta(file){
 const fd=fs.openSync(file,'r')
 let buf=Buffer.alloc(1<<20),start=0,end=0,pos=0
 const need=n=>{
   if(pos+n<=end)return
   if(n>buf.length)buf=Buffer.concat([buf,Buffer.alloc(n)])
   const keep=buf.subarray(pos-start,end-start)
   keep.copy(buf,0)
   start=pos;end=pos+keep.length
   while(end<pos+n){
     const read=fs.readSync(fd,buf,end-start,buf.length-(end-start),end)
     if(!read)throw Error('This is not a complete GGUF model file.')
     end+=read
   }
 }
 const at=()=>pos-start
 const u32=()=>{need(4);const v=buf.readUInt32LE(at());pos+=4;return v}
 const u64=()=>{need(8);const v=Number(buf.readBigUInt64LE(at()));pos+=8;return v}
 const str=()=>{const n=u64();if(n>1e8)throw Error('Unreadable GGUF metadata.');need(n);const v=buf.toString('utf8',at(),at()+n);pos+=n;return v}
 const sizes={0:1,1:1,2:2,3:2,4:4,5:4,6:4,7:1,10:8,11:8,12:8}
 function scalar(type){
   if(type===8)return str()
   const n=sizes[type]
   if(!n)throw Error('Unreadable GGUF metadata.')
   need(n)
   const i=at()
   const v=[()=>buf.readUInt8(i),()=>buf.readInt8(i),()=>buf.readUInt16LE(i),()=>buf.readInt16LE(i),()=>buf.readUInt32LE(i),
     ()=>buf.readInt32LE(i),()=>buf.readFloatLE(i),()=>buf.readUInt8(i)!==0,null,null,()=>Number(buf.readBigUInt64LE(i)),
     ()=>Number(buf.readBigInt64LE(i)),()=>buf.readDoubleLE(i)][type]()
   pos+=n
   return v
 }
 try{
   need(4)
   if(buf.toString('latin1',0,4)!=='GGUF')throw Error('Choose a .gguf model file.')
   pos=4
   const version=u32()
   if(version<2)throw Error('This GGUF version is too old. Download a current copy of the model.')
   u64()
   const count=u64(),meta={}
   for(let k=0;k<count;k++){
     const key=str(),type=u32()
     if(type!==9){meta[key]=scalar(type);continue}
     const inner=u32(),n=u64()
     if(inner===8)for(let j=0;j<n;j++){const len=u64();pos+=len}
     else{
       const width=sizes[inner]
       if(!width)throw Error('Unreadable GGUF metadata.')
       if(n<=1024){const list=[];for(let j=0;j<n;j++)list.push(scalar(inner));meta[key]=list}
       else pos+=width*n
     }
   }
   return meta
 }finally{fs.closeSync(fd)}
}

// Facts Studio needs from the metadata: architecture, trained context and the size of one token in the KV cache.
function describe(meta){
 const arch=meta['general.architecture']||''
 const get=k=>meta[arch+'.'+k]
 const layers=get('block_count')||0
 const heads=get('attention.head_count'),width=get('embedding_length')
 const kvHeads=get('attention.head_count_kv')??heads
 const headK=get('attention.key_length')||(width&&heads?width/(Array.isArray(heads)?Math.max(...heads):heads):128)
 const headV=get('attention.value_length')||headK
 let perToken=0
 // Sliding-window layers (Gemma 3 and 4) keep only the last few thousand tokens, so only the global layers grow
 // with the context. The pattern marks each sliding layer true.
 const sliding=get('attention.sliding_window_pattern')
 const global=Array.isArray(sliding)&&sliding.length===layers?i=>!sliding[i]:()=>true
 if(Array.isArray(kvHeads))perToken=kvHeads.reduce((s,h,i)=>s+(global(i)?h*(headK+headV):0),0)
 else if(Array.isArray(sliding)&&sliding.length===layers)perToken=sliding.filter(x=>!x).length*(kvHeads||0)*(headK+headV)
 else{
   const interval=get('full_attention_interval')
   const attention=interval>1?Math.ceil(layers/interval):layers
   perToken=attention*(kvHeads||0)*(headK+headV)
 }
 return {arch,name:meta['general.name']||'',layers,trained:get('context_length')||0,kvPerToken:perToken*2}
}
module.exports={readMeta,describe}
