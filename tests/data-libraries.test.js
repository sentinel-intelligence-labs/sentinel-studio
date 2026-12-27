// The data engine's larger libraries: downloaded the first time a program imports them, then used offline.
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {sandboxRuntime,agentWorkspaces,dataEnginePins,dataExtras}=require('../web/runtime/workspace')
const runtime=sandboxRuntime(path.join(__dirname,'..','.studio-local','functions'))
const ready=runtime.ready()&&runtime.data.ready()

test('each extra library lists only pinned files, and only imported libraries are fetched',async()=>{
  const pins=dataEnginePins()
  for(const [module,files] of Object.entries(pins.extras))for(const f of files)assert.ok(pins.extraFiles[f]?.sha?.length===64,module+' needs '+f)
  let fetched=0
  const original=global.fetch
  global.fetch=async()=>{fetched++;throw Error('offline')}
  try{
    const engine={pyodide:fs.mkdtempSync(path.join(os.tmpdir(),'extras-'))}
    await assert.rejects(dataExtras(engine,'import sklearn',false),/downloads are disabled/)
    assert.equal(fetched,0)
    assert.deepEqual(await dataExtras(engine,'import numpy as np\nimport pandas'),{pure:[],preload:''})
    await assert.rejects(dataExtras(engine,'from sklearn.linear_model import LinearRegression'),/sklearn is downloaded the first time a program uses it, and the download failed \(offline\)/)
    assert.equal(fetched,1)
  }finally{global.fetch=original}
})

test('programs use SciPy, scikit-learn, statsmodels, polars and seaborn in the data engine',{skip:!ready&&'data engine not installed',timeout:900000},async()=>{
  const ws=agentWorkspaces(fs.mkdtempSync(path.join(os.tmpdir(),'studio-extras-')),runtime)
  const id=ws.create(),signal=AbortSignal.timeout(840000)
  ws.write(id,'data.csv','x,y\n1,2.1\n2,3.9\n3,6.2\n4,7.8\n5,10.1\n')
  const r=await ws.runPython(id,[
    'import pandas as pd, polars as pl, seaborn as sns, statsmodels.api as sm',
    'from scipy import stats',
    'from sklearn.linear_model import LinearRegression',
    'df=pd.read_csv("data.csv")',
    'print(round(stats.pearsonr(df.x,df.y)[0],3))',
    'print(round(LinearRegression().fit(df[["x"]],df.y).coef_[0],2))',
    'print(round(sm.OLS(df.y,sm.add_constant(df.x)).fit().params["x"],2))',
    'print(pl.read_csv("data.csv").select(pl.col("y").sum()).item())',
    'sns.regplot(data=df,x="x",y="y",ci=None).figure.savefig("fit.png")'
  ].join('\n'),signal)
  assert.equal(r.ok,true,r.stderr)
  assert.equal(r.engine,'data')
  assert.deepEqual(r.stdout.trim().split('\n'),['0.999','1.99','1.99','30.1'])
  assert.deepEqual(r.files.map(f=>f.name),['fit.png'])
  ws.remove(id)
})

test('programs write Word, PowerPoint and PDF files and read PDF in the data engine',{skip:!ready&&'data engine not installed',timeout:900000},async()=>{
  const ws=agentWorkspaces(fs.mkdtempSync(path.join(os.tmpdir(),'studio-docs-')),runtime)
  const id=ws.create(),signal=AbortSignal.timeout(840000)
  const r=await ws.runPython(id,[
    'from docx import Document',
    'from pptx import Presentation',
    'from reportlab.pdfgen import canvas',
    'from pypdf import PdfReader',
    'd=Document();d.add_heading("Planets",1);t=d.add_table(rows=2,cols=2);t.cell(1,0).text="Mars";d.save("planets.docx")',
    'p=Presentation();s=p.slides.add_slide(p.slide_layouts[1]);s.shapes.title.text="Results";p.save("results.pptx")',
    'c=canvas.Canvas("report.pdf");c.drawString(72,720,"Quarterly report");c.save()',
    'print(PdfReader("report.pdf").pages[0].extract_text().strip())',
    'print(Document("planets.docx").tables[0].cell(1,0).text)'
  ].join('\n'),signal)
  assert.equal(r.ok,true,r.stderr)
  assert.deepEqual(r.stdout.trim().split('\n'),['Quarterly report','Mars'])
  assert.deepEqual(r.files.map(f=>f.name).sort(),['planets.docx','report.pdf','results.pptx'])
  ws.remove(id)
})
