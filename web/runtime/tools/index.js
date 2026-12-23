// Studio's built-in tools, one module per file. To add a tool, write a module like calculator.js and list it here.
// Order matters twice: a module can use the helpers shared by the modules listed before it, and tools appear in
// Studio's tool list in this order. In the browser and in deployed agents the modules are global functions; in Node
// they are loaded with require.
function studioToolModules(){
 return [
  typeof toolWeather==='function'?toolWeather:require('./weather'),
  typeof toolCalculator==='function'?toolCalculator:require('./calculator'),
  typeof toolDateTime==='function'?toolDateTime:require('./date-time'),
  typeof toolTable==='function'?toolTable:require('./table'),
  typeof toolReadWebPage==='function'?toolReadWebPage:require('./read-web-page'),
  typeof toolCurrency==='function'?toolCurrency:require('./currency')
 ]
}
if(typeof module!=='undefined')module.exports=studioToolModules
