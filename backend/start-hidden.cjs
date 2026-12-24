// Run by the Startup-folder shortcut on Windows: starts Studio without a window, then exits, so the minimised
// window the shortcut opens closes at once. See background.js.
const path=require('node:path')
require('./background').background({root:path.join(__dirname,'..'),env:{...process.env,STUDIO_NO_OPEN:'1'}}).startHidden()
