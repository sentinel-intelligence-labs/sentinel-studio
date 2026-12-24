// Node entry to the deployed-agent runtime: everything in the files below under one require, for the Studio server,
// tests and tools. Studio's page and deployed agents load the files themselves (index.html, runtimeFiles in deploy.js).
module.exports={...require('./attachments'),...require('./providers'),...require('./web-tools'),...require('./schedules'),...require('./triggers'),...require('./channels'),...require('./database'),...require('./connectors'),...require('./agent-server')}
