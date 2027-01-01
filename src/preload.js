'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const names = ['boot', 'imagesUnder', 'setMenu', 'defaultApps', 'awake', 'settings', 'list', 'open', 'pickFolder', 'pickFiles', 'pickVideos', 'probe', 'image', 'imageMeta', 'thumb', 'storeThumb', 'strip', 'trash', 'reveal', 'copyImage', 'saveImage', 'snapshot', 'trim', 'losslessPlan', 'join', 'cancelJob', 'openLink', 'tube', 'tubeSave', 'getPos', 'setPos', 'subs', 'loadSub', 'pickSub', 'checkUpdate', 'applyUpdate', 'updatePage', 'saveLink', 'cancelLink', 'cancelDownload', 'cacheLink', 'browse', 'describe', 'fullscreen', 'overlay'];
const api = {};
for (const n of names) {
  api[n] = async (...a) => {
    const r = await ipcRenderer.invoke(n, ...a);
    if (r.error !== undefined) throw new Error(r.error);
    return r.ok;
  };
}
api.pathOf = (file) => webUtils.getPathForFile(file);
api.on = (channel, fn) => { if (['job:progress', 'open', 'fullscreen', 'link:status', 'download', 'tube'].includes(channel)) ipcRenderer.on(channel, (_e, v) => fn(v)); };
contextBridge.exposeInMainWorld('api', api);
