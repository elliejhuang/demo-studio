// Tells the page it's in the app, where the menu bar does what Terminal does otherwise.
const { contextBridge } = require('electron')
contextBridge.exposeInMainWorld('studioApp', true)
