// Database drivers for SQL tools in Studio. Each pinned package (see databaseDriverPins in web/runtime/database.js) is
// installed once with npm into the local folder and loaded from there. Deployed agents list them in package.json instead.
const {packageFolder}=require('./packages')
async function loadDriver(name,version){
 if(!['pg','mysql2','tedious'].includes(name))throw Error('Unknown database driver.')
 return (await packageFolder('drivers',name+'-'+version,{[name]:version},'the '+name+' database driver')).require(name)
}
module.exports={loadDriver}
