process.title = 'Xender Lite Runtime'
const os = require('os');
const fs = require('fs-extra');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const child_process = require('child_process');

const qrcode = require('qrcode');
const express = require('express');
const cookie = require('cookie');
const { Server } = require('socket.io')
const {Logger} = require('node-logger');
const multer = require('multer')
const { WifiPlus, } = require('node-wifi-plus');
const  { JSONDB } = require('low-json-db')

// custom modules
const generator = require('./modules/generator')
const network = require('./modules/networkinfo')
const license = require('./modules/license')
const loghandler = require('./modules/log')
const { getFileCategory, getUniqueFilePath} = require('./modules/utility')
const { setupXenderBrowser } = require('./modules/xender-browser');
const dialo = require('./modules/windows-dialog');

// Fix for pkg + webview-node
// Tell webview-node where the real host is
process.env.WEBVIEW_HOST = path.resolve('bin', 'webview2-host.exe');

const { WebView } = require('webview-node')

// Path config
const datapath = path.resolve(process.env.LOCALAPPDATA, 'Xender Lite')
const tempdir = path.resolve(os.tmpdir(), 'Xender Lite')
const logpath = path.resolve(datapath, 'logs')
const chunkpath = path.resolve(tempdir, 'chunks')
const recentpath = path.resolve(datapath, 'Recent')
const configpath = path.resolve(datapath, 'config.json')
const settingpath = path.resolve(datapath, 'setting.json')
const webviewdata = path.resolve(datapath, 'Webview Data')
fs.ensureDirSync(datapath); fs.ensureDirSync(tempdir);
fs.ensureDirSync(logpath); fs.ensureDirSync(chunkpath);

// Little helpers
const loger = new Logger({
  path: logpath,                 // where to store log files
  showConsole: false,
  maxFileSize: 200 * 1024,
})

const log = console.log; const err = console.error;
const errlog = console.error; const version = '2.0.0';

// App setting and config
let setting = settingdata(settingpath)
let config = configdata(configpath)

// ========== Simple Web Auth ==========
const approvedTokens = new Map(); // token → { created: Date, ip: string }

function generateToken() { return crypto.randomBytes(16).toString('hex');}
function isTokenValid(token) {return token && approvedTokens.has(token);}

// Module config
let wifi
try {
    wifi = new WifiPlus({
        autoReconnect: true,
        watchInterval: 1450,
    })
} catch (error) { errlog('[WIFI ERR] an error occur, ERR:', error.message)}

const win = new WebView({
  title: 'Xender Lite',
  width: 1200,
  height: 700,
  minWidth: 800,
  windowsHide: true,
  devTools: false,
  backgroundColor: setting.theme === 'light' ? '#f1f1f1' : setting.theme === 'dark' ? '#070707' : '#f0f0f0',
  userDataFolder: webviewdata
});
 
const db = new JSONDB(datapath) 
const recent = db.collection({ name: 'recent', lazy: true, autoWrite: true,autoId: true})

 
function settingdata(filepath = settingpath) {
   const layout = {
        theme: "light", accent: "primary",
        hideOnWeb: false, autoOrganise: true,
        savefolder: path.resolve(os.homedir(), 'desktop', 'Xender Lite'),
        servepaths: [
            path.resolve(os.homedir(), 'desktop'), path.resolve(os.homedir(), 'document'),
            path.resolve(os.homedir(), 'download'), path.resolve(os.homedir(), 'music'), 
            path.resolve(os.homedir(), 'pictures'), path.resolve(os.homedir(), 'videos'),
        ]
    }
    fs.ensureFileSync(settingpath)
    const data = function (){
        try {
            const sett = JSON.parse(fs.readFileSync(filepath))
            layout.theme = sett.theme || layout.theme
            layout.accent = sett.accent || layout.accent
            layout.hideOnWeb = typeof sett.hideOnWeb ===  'boolean' ? sett.hideOnWeb : layout.hideOnWeb
            layout.autoOrganise = typeof sett.autoOrganise === 'boolean' ? sett.autoOrganise : layout.autoOrganise
            layout.savefolder = typeof sett.savefolder === 'string' ? path.resolve(sett.savefolder) : layout.savefolder
            layout.servepaths = typeof sett.servepaths === 'object' ? sett.servepaths : layout.servepaths
            saveSetting(layout)
            return layout
        } catch (error) {
            err('[PARSEING ERR] fail to parse setting json', error.message)
            saveSetting(layout)
            return layout
        }
    }
    return data()
}
function saveSetting(data = setting) {
    try {
        const s = JSON.stringify(data, null, 2)
        fs.writeFileSync(settingpath, s)
    } catch (error) {
        err('[SAVE ERR] fail to save setting data', error.message)
    }
}

function configdata(filepath = configpath) {
    const layout = {
        ports: {
            default: generator.generatePortNumber(5), lanport: generator.generatePortNumber(5),
            socketport: generator.generatePortNumber(5), tcpport: generator.generatePortNumber(5)
        },
    }
    try {
        const conf = JSON.parse(fs.readFileSync(filepath))
        layout.ports = typeof conf.ports === 'object' ? conf.ports : layout.ports;
        layout.ports.default = typeof conf.ports.default === 'number' ? conf.ports.default : layout.ports.default
        layout.ports.lanport = typeof conf.ports.lanport === 'number' ? conf.ports.lanport : layout.ports.lanport
        layout.ports.socketport = typeof conf.ports.socketport === 'number' ? conf.ports.socketport : layout.ports.socketport
        layout.ports.tcpport = typeof conf.ports.tcpport === 'number' ? conf.ports.tcpport : layout.ports.tcpport
        saveConfig(layout); return layout
    } catch (error) {
        err('[PARSEING ERR] fail to parse config json', error.message)
        saveConfig(layout); return layout
    }
}
function saveConfig(data = config) {
    try {
        const s = JSON.stringify(data, null, 2)
        fs.writeFileSync(configpath, s)
    } catch (error) {
        err('[SAVE ERR] fail to save config data', error.message)
    }
}

const ACCENTS = {
    primary: { icon: path.resolve('res/icon.ico') }, colored: {icon: path.resolve('res/icon-color.ico') },
    neon: { icon: path.resolve('res/icon-dark.ico') },
};

function getIcon(accent = 'primary') {
    const found = ACCENTS[accent] || ACCENTS.primary;
    return found.icon
}
const app = express()
const lanapp = express()

app.use(express.static(path.resolve('static')),express.json())
lanapp.use(express.static(path.resolve('static')),express.json())

app.get('/', (req, res, next) =>{
    try {
        res.status(200).sendFile(path.resolve('views', 'local', 'index.html'))
    } catch (err) { next(err)}
})
app.get('/files', (req, res, next) =>{
    try {
        res.status(200).sendFile(path.resolve('views', 'local', 'files.html'))
    } catch (err) { next(err)}
})
app.get('/devices', (req, res, next) =>{
    try {
        res.status(200).sendFile(path.resolve('views', 'local', 'devices.html'))
    } catch (err) { next(err)}
})
app.get('/settings', (req, res, next) =>{
    try {
        res.status(200).sendFile(path.resolve('views', 'local', 'settings.html'))
    } catch (err) { next(err)}
})
app.get('/log', (req, res, next) =>{
    try {
        res.status(200).sendFile(path.resolve('views', 'local', 'log.html'))
    } catch (err) { next(err)}
})
app.get('/license', (req, res, next) =>{
    try {
        res.status(200).sendFile(path.resolve('views', 'local', 'license.html'))
    } catch (err) { next(err)}
})
app.get('/license-data', (req, res, next) =>{
    try {
        const modulename = req.query.module
        if(typeof modulename !== 'string' || !modulename) return res.status(404).json({error: 'module not found'})
        const data = license.getName(modulename)
        if (data && data.path && fs.existsSync(data.path)) {
            return res.status(200).sendFile(path.resolve(data.path))
        } else{
            return res.status(400).send('License content not found.')
        }
    } catch (error) {
        next(error)
    }
})
app.get('/log-data', (req, res, next) =>{
    try {
        const modulename = req.query.name
        if(typeof modulename !== 'string' || !modulename) return res.status(404).json({error: 'log not found not found'})
        const content = loghandler.getLogFileContent(modulename)
    if (!content) {
        return res.status(404).send('no log found, seems like this logdoes not exist')
    } else{
        return res.status(200).send(content)
    }
    } catch (error) {
        next(error)
    }
})
app.use((err, req, res, next) =>{
    if (err) {
        errlog('[APP ROUTE] An error from App route ', err)
    } else{

    }
})

// Auth middleware for LAN (Web Mode)
lanapp.use(async (req, res, next) => {
  // Allow static files if you want (optional)
  if (req.path.startsWith('/static') || req.path.endsWith('.css') || req.path.endsWith('.js') || req.path.endsWith('.ico')) {
    return next();
  }
  req.cookies = cookie.parse(req.headers.cookie || '');
  const token = req.cookies?.xender_auth;

  // Already approved
  if (isTokenValid(token)) {return next();}

  // Ask the desktop user
  try {
    win.flash(); win.focus();
    const allowed = await win.dialog.confirm(
      `Someone is trying to access Xender Lite Web Mode with. IP: ${req.ip}, Path: ${req.path}, Allow this device?`,
      'Xender Lite - Access Request'
    );

    if (allowed === true || allowed === 'true') {
      // Generate token and save it
      const newToken = generateToken();
      approvedTokens.set(newToken, {
        created: new Date(),
        ip: req.ip
      });

      // Set cookie (valid for 7 days)
      res.cookie('xender_auth', newToken, {
        maxAge: 3 * 24 * 60 * 60 * 1000, // 7 days
        httpOnly: true,
        sameSite: 'lax'
      });

      return next();
    } else {
      // Rejected
      return res.status(403).send(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Access Denied</title>
          <style>
            body { font-family: Arial; background: #1a1a1a; color: #fff; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
            .box { text-align: center; padding: 40px; background: #2d2d2d; border-radius: 12px; }
            h1 { color: #ff5555; }
          </style>
        </head>
        <body>
          <div class="box">
            <h1>Access Denied</h1>
            <p>The owner of this Xender Lite device rejected your request.</p>
          </div>
        </body>
        </html>
      `);
    }
  } catch (err) {
    errlog('[LAN APP] fail in validating request, Auth dialog error:', err.message);
   next(err)
  }
});

lanapp.get('/upload-page', async (req, res, next) =>{
    try {
        return res.status(200).sendFile(path.resolve('views', 'lan', 'upload.html'))
    } catch (error) {
        next(error)
    }
})

lanapp.get('/download', async (req, res, next) =>{
    try {
        const filepath = req.query.path
        if (!filepath || typeof filepath !== 'string') {
            return res.status(400).send('')
        }
        if (fs.existsSync(path.resolve(filepath))) {
            return res.status(200).download(path.resolve(filepath))
        }
        res.status(404).send('')
    } catch (error) {
        next(error)
    }
})


fs.ensureDirSync(chunkpath);

try {
    wifi.on('error', err =>{
        errlog('[APP WIFI] error at wifi module', err.stack)
    })
} catch (error) {}

const apphttp = http.createServer(app)
const appsocket = new Server(apphttp, {cors: { methods: ['GET', 'POST']}})


const lanhttp = http.createServer(lanapp)
const lansocket = new Server(lanhttp, {cors: { methods: ['GET', 'POST']}})

const port = config.ports.default
apphttp.listen(port, async (err)=>{
    if (err) {
        if (err.code === 'EADDRINUSE') {
            dialo.error(`Fail to start Xender Lite, ERROR: ${err.code || '10Rx0017D2'}, Xender Lite configure port is in use `, 'Xender Lite')
            setTimeout(() => {
                process.exit(1)
            }, 80);
        }
        errlog('[APP HTTP] Error starting local app http ', err.message)
        dialo.error(`Fail to start Xender Lite, ERROR: ${err.code || '00Rx0017D2'} `, 'Xender Lite')
    }
    try {
        log('[APP HTTP] App start successfully.')
        win.loadURL('http://localhost:'+port)
        win.setIcon(getIcon(setting.accent))
        let ipaddress = network.getLocalIP()
        let isontranfer = false
        let isinwifi = false
        let isspawn = false
        wifi.on('connect', () =>{
            isinwifi = true
            ipaddress = network.getLocalIP()
        })
        wifi.on('reconnect', () =>{
            isinwifi = true
        })
        wifi.on('disconnect', () =>{
            isinwifi = false
        })
        wifi.on('networkChange', async () =>{
            if (isontranfer && ipaddress !== network.getLocalIP()) {
                await win.dialog.confirm(
                    'We detect a network change will you like to switch the View to the new Network',
                    'Xender Lite'
                ).then(async result =>{
                    if (result === "true" || true) {
                        ipaddress = network.getLocalIP()
                        await closelanapp(appsocket)
                        await startLanapp(ipaddress, appsocket)
                    }
                })
            }
        })
        
        const getQrcode = (string = `http://${lanhttp.address().address}:${lanhttp.address().port}`) => {
            return qrcode.toDataURL(string).then(link => {return link;
            }).catch(err => {
                err('[QRCODE] Fail to create qrcode for link ', err.message);return 'about:blank'
            })
        }
        lanhttp.on('error', (err) =>{
            errlog('[LAN HTTP] server error in error event:', err.message, err.stack)
            if (err.name && err.name === 'EACCES' ) {
                win.dialog.error('Unespected permission error, try running as administrator', 'Xender Lite');
            }
        })
        const startLanapp = async (ip = ipaddress, socket) =>{
            ipaddress = network.getLocalIP()
            if (!lanhttp.listening){
                ipaddress = network.getLocalIP()
                if (await wifi.isConnected() && ip) {
                    try {
                        lanhttp.listen(config.ports.lanport, ip, async (err) =>{
                            if (err  || !err) {
                                if (err.code === 'EADDRINUSE') {
                                    errlog('[LAN APP] Error starting local app http ', err.message)
                                }
                                win.dialog.error('fail to start web server code:', err.code, 'xender lite')
                                errlog('[LAN APP] fail to start lan app')
                            }
                            log('[LAN APP] lan start on port', `http://${lanhttp.address().address}:${lanhttp.address().port}`)
                            if (!isspawn) {
                                isspawn = true
                                child_process.exec(`start http://${lanhttp.address().address}:${lanhttp.address().port}`)
                            }
                            if (socket) {
                                const qr = await getQrcode(`http://${lanhttp.address().address}:${lanhttp.address().port}`)
                                const lanlink = `http://${lanhttp.address().address}:${lanhttp.address().port}`
                                socket.broadcast.emit('web-server-started', { link: lanlink, qr: qr })
                                socket.emit('web-server-started', { link: lanlink, qr: qr })
                                socket.emit('qrcode', qr)
                                socket.broadcast.emit('qrcode', qr)
                            }
                        })
                    } catch (error) {
                        console.log(error)
                    }
                } else {
                    try {
                        win.dialog.warning('You are not connected to a WIFI network, Connect and try again', 'Xender Lite')
                    } catch (error) {
                        errlog('[APP HTTP], fail to notify about wifi', error.message)
                    }
                }
            }
        }
        const closelanapp = async (socket) =>{
            try {
                if (lanhttp.listening) {
                    await lanhttp.close()
                    isontranfer = false
                    socket.broadcast.emit('web-server-stopped', true)
                    socket.emit('web-server-stopped', true)
                    socket.emit('web-server-closed', true)
                } else{
                    socket.broadcast.emit('web-server-stopped', true)
                    socket.emit('web-server-stopped', true)
                    socket.emit('web-server-closed', true)
                }
            } catch (er) {
                errlog('[LAN APP] err, fail to close lan http', er.message)
            }
        }

        appsocket.on('connection', async (socket) =>{

            if (lanhttp.listening) {
                const qr = await getQrcode(`http://${lanhttp.address().address}:${lanhttp.address().port}`)
                const lanlink = `http://${lanhttp.address().address}:${lanhttp.address().port}`;
                socket.emit('web-server-started', { link: lanlink, qr: qr })
                socket.emit('qrcode', qr)
                socket.emit('lan-link', lanlink)
            }

            socket.on('start-web-server',  async () =>{
                ipaddress = network.getLocalIP()
                if(!lanhttp.listening) {
                    await startLanapp(ipaddress, socket).then(() =>{
                    }).catch(er => {
                        win.dialog.error('Fail to start LAN server, pls try again', 'Xender Lite')
                        errlog('[LAN APP] failt to start lan app', er.message)
                    })
                } else {
                    const qr = await getQrcode(`http://${lanhttp.address().address}:${lanhttp.address().port}`)
                    const lanlink = `http://${lanhttp.address().address}:${lanhttp.address().port}`
                    socket.broadcast.emit('web-server-started', { link: lanlink, qr: qr })
                    socket.emit('web-server-started', { link: lanlink, qr: qr })
                }
            });
            socket.on('stop-web-server',  async () =>{
                if(lanhttp.listening) {
                    if (isontranfer) {
                        win.flash(); win.focus()
                        await win.dialog.confirm('There is A current Transfer Inprogress, are you sure you want to close it.', 'Xender Lite'
                        ).then(async re => {
                            if (re === 'true' || true) {await closelanapp(socket).catch(er => log('[LAN APP] fail to close lan app', er.message)) }
                        })
                    }
                    await closelanapp().catch(er => errlog('[LAN APP] fail to close lan app', er.message))
                }else{socket.broadcast.emit('web-server-stopped', true); socket.emit('web-server-stopped', true)}
            });

            socket.on('get-recent-transfers', async () =>{
                try {
                        const data = await recent.find({}).limit(40).toArray()
                    if (data && data.length !== 0) {
                        socket.emit('recent-transfers', data)
                    }
                } catch (error) {
                    errlog('[RECENT DB] fail to find recent data', error.message)
                }
            })

            socket.on('get-connected-devices', async () =>{
               try {
                    const scanwifi = await wifi.getCurrentConnection()
                    socket.emit('connected-devices', [scanwifi])
               } catch (error) {
                    err('[WIFI ERR] wifi error at scanning', error.message)
               }
            })
            socket.on('connect-device', async  (payload) =>{
               try {
                    await wifi.connect(payload.ssid || payload.name, payload.password || '').then((connect) =>{
                        socket.emit('connect-device-result', {ok: true, success: true})
                    }).catch((err) =>{
                        errlog('[WIFI ERR] error connecting wifi', err.message)
                        socket.emit('device-connect-error', false)
                    })
               } catch (error) {
                    errlog('[WIFI ERR] wifi error at connecting', error.message)
               }
            })

            socket.on('disconnect-device', async (device) =>{
                await wifi.disconnect().then(discon =>{
                }).catch(error =>{
                    errlog('[WIFI ERR] fail to diconnect wifi', error.message)
                })
            })
            
            wifi.on('connect', (device) =>{socket.emit('connected-devices', [device])})
            wifi.on('disconnect', async (device) =>{
                socket.emit('connected-devices', [])
                const scanwifi = await wifi.scan()
                socket.emit('wifi-devices', scanwifi)
            })

            socket.on('scan-wifi-devices', async () =>{
               try {
                    const scanwifi = await wifi.scan()
                    socket.emit('wifi-devices', scanwifi)
               } catch (error) {
                    errlog('[WIFI ERR] wifi error at scanning', error.message)
                    socket.emit('scan-error', {})
               }
            })
            socket.on('get-wifi-devices', async () =>{
               try {
                    const scanwifi = await wifi.scan()
                    socket.emit('wifi-devices', scanwifi)
               } catch (error) {
                    errlog('[WIFI ERR] wifi error at scanning', error.message)
                    socket.emit('scan-error', {})
               }
            })

            socket.emit('version', version);
            socket.on('app-version', () => {socket.broadcast.emit('version', version);});

            // Web mode
            socket.emit('web-mode', setting.hideOnWeb);
            socket.on('get-web-mode', () => {socket.emit('web-mode', setting.hideOnWeb);});
            socket.on('save-web-mode', (mode) => {
                setting.hideOnWeb = typeof mode === 'boolean' ? mode : true;
                saveSetting();
                socket.broadcast.emit('web-mode', setting.hideOnWeb);
                socket.emit('web-mode', setting.hideOnWeb);
            });

            // Auto-organise
            socket.emit('auto-organize', setting.autoOrganise);
            socket.on('get-auto-organize', () => {socket.emit('auto-organize', setting.autoOrganise);});
            socket.on('save-auto-organize', (mode) => {
                setting.autoOrganise = mode;saveSetting();
                socket.broadcast.emit('auto-organize', setting.autoOrganise);
            });

            // Save directory
            socket.emit('save-dir', setting.savefolder);
            socket.on('save-save-dir', (dir) => {
                setting.savefolder = path.resolve(dir);saveSetting();
                socket.broadcast.emit('save-dir', dir);
            });

            // Scan directories
            socket.emit('scan-dir', setting.servepaths);
            socket.on('get-scan-dir', () => {socket.emit('scan-dir', setting.servepaths);});
            socket.on('add-scan-dir', (dir) => {
                if (!setting.servepaths.includes(dir)) {
                    setting.servepaths.push(dir); config.servepaths.push(dir);
                    saveSetting(); saveConfig();
                    socket.broadcast.emit('scan-dir', setting.servepaths);
                }
            });
            socket.on('remove-scan-dir', (dir) => {
                setting.servepaths = setting.servepaths.filter((item) => item !== dir);
                saveSetting(); socket.broadcast.emit('scan-dir', setting.servepaths);
            });

            // Theme
            socket.emit('theme', setting.theme);
            socket.on('get-theme', () => {socket.emit('theme', setting.theme);});
            socket.on('save-theme', (theme) => {
                setting.theme = theme === 'dark' || 'light' ? theme : 'light';
                saveSetting(); socket.broadcast.emit('theme', setting.theme);
            });

            // Accent
            socket.emit('accent', setting.accent);
            socket.on('get-accent', () => {socket.emit('accent', setting.accent);});
            socket.on('save-accent', (accent) => {
                setting.accent = accent === 'primary' || 'color' || 'colored' || 'noen' ? accent : 'primary';
                saveSetting(); win.setIcon(getIcon(setting.accent));socket.broadcast.emit('accent', setting.accent);
            });

            // Full settings
            socket.on('user-setting', () => {socket.emit('setting', setting);});

            socket.on('select-saving-dir', async () =>{
                await win.dialog.selectFolder({}).then(async (dir) =>{
                    setting.savefolder = path.resolve(dir);
                    saveSetting();socket.emit('save-dir', dir)
                })
            })

            socket.on('select-file', () =>{
                try {
                    win.dialog.selectFile({multiple: true}).then(file =>{
                        log('selected files', file)
                        if (!isinwifi) return win.dialog.info('You are not connected, Connect and start the web app to continue', 'Xender Lite');
                        if (typeof file === 'string') {
                            lansocket.emit('download-file', file)
                        } else if (typeof file === 'object') {
                            file.forEach(f =>{
                                lansocket.emit('download-file', file)
                            })
                        }
                    }).catch(err =>{
                        errlog('[WIN ERR] fail to select file', err.message)
                        socket.emit('select-file-err', false)
                    })
                } catch (error) {
                    errlog('[WIN ERR] fail to select file', error.message)
                    socket.emit('select-file-err', false)
                }
            }) 
            
            socket.on('get-license-list', () =>{
                try {
                   socket.emit('license-list', {
                    modules: license.getAll()
                }) 
                } catch (error) {
                    errlog('[APP LICENSE] error sending liense data ', error.message)
                }
            })

            socket.emit('log-list', loghandler.getLogFileList())
            socket.on('get-log-list', () =>{socket.emit('log-list', loghandler.getLogFileList())})

            socket.on('clear-cache', () =>{
                try {
                    loghandler.deletAllLogs()
                    db.dropCollection('recent')
                    fs.emptyDirSync(chunkpath)
                } catch (error) {
                    errlog('[CACHE ERR] fail to clear cache', error.message)
                }
            })
            socket.on('remove-transfer', async file =>{
                if (file && (file.path || file.name)) {
                    try {
                        await recent.deleteOneAsync({ path: (file.path || file.name )})
                    } catch (error) {
                        errlog('[DB ERR] fail to delete data', error.message)
                    }
                }
            })
            lansocket.on('connection', (socket) =>{
                // Theme
                socket.emit('theme', setting.theme);
                socket.on('get-theme', () => {socket.emit('theme', setting.theme);});
                // Accent
                socket.emit('accent', setting.accent);
                socket.on('get-accent', () => {socket.emit('accent', setting.accent);});

            })

        })
        
        lansocket.on('connection', (socket) =>{
            // Theme
            socket.emit('theme', setting.theme);
            socket.on('get-theme', () => {socket.emit('theme', setting.theme);});
            // Accent
            socket.emit('accent', setting.accent);
            socket.on('get-accent', () => {socket.emit('accent', setting.accent);});

        })

        win.on('close', async (event) =>{
            if (isontranfer) {
                await win.dialog.confirm(
                    'There is a current Ongoing transfer are you show you want to close',
                    'Xender Lite'
                ).then(res =>{
                    if (res === 'true' || res === true) {
                        closelanapp()
                        isontranfer = false
                        process.exit(0)
                    }
                })
                setTimeout(() => {
                    event.preventDefault()
                }, 1000);
            } else{
                win.close() 
                process.exit(0)    
            }
        })
        if(!setting.hideOnWeb){
            if (setting.servepaths.length !== 0) {
                 const browser = setupXenderBrowser(lanapp, lansocket, {
                    roots: setting.servepaths,
                    routePrefix: '/files',
                    uploadPath: '/upload-page',
                    socketRoom: 'xender',
                });
            } else {
                const browser = setupXenderBrowser(lanapp, lansocket, {
                    rootDir: setting.savefolder || path.resolve(os.homedir(), 'Xender Lite'),
                    routePrefix: '/files',
                    uploadPath: '/upload-page',
                    socketRoom: 'xender',
                });
            }
        }

        lanapp.get('/', async (req, res, next) =>{
            try {
                if(setting.hideOnWeb){
                    return res.status(200).sendFile(path.resolve('views', 'lan', 'index.html'))
                } else{
                    return res.status(300).redirect('/files')
                }
            } catch (error) {
                next(error)
            }
        })
        fs.ensureDirSync(chunkpath)
        const upload = multer({ dest: chunkpath });
        // ========== RESUMABLE UPLOAD ==========
        lanapp.post('/upload-file', upload.single('file'), async (req, res) => {
            
            try {
                isontranfer = true
                // Resumable.js fields
                const chunkNumber = parseInt(req.body.resumableChunkNumber || req.query.resumableChunkNumber || '1');
                const totalChunks = parseInt(req.body.resumableTotalChunks || req.query.resumableTotalChunks || '1');
                const chunkSize = parseInt(req.body.resumableChunkSize || req.query.resumableChunkSize || '0');
                const totalSize = parseInt(req.body.resumableTotalSize || req.query.resumableTotalSize || '0');
                const identifier = req.body.resumableIdentifier || req.query.resumableIdentifier || '';
                const filename = req.body.resumableFilename || req.query.resumableFilename || (req.file && req.file.originalname) || 'unknown';

                if (!req.file) {return res.status(400).json({ error: 'No chunk received' });}

                // Create a folder for this file's chunks
                const fileChunkDir = path.join(chunkpath, identifier);
                fs.ensureDirSync(fileChunkDir);

                // Move current chunk to its place
                const chunkPath = path.join(fileChunkDir, `chunk_${chunkNumber}`);
                fs.renameSync(req.file.path, chunkPath);

                // Emit progress
                const progress = Math.round((chunkNumber / totalChunks) * 100);
                appsocket.emit('upload:progress', {
                    id: identifier,
                    name: filename, progress,
                    chunk: chunkNumber, totalChunks
                });

                // If not the last chunk, just acknowledge
                if (chunkNumber < totalChunks) {
                return res.status(200).json({ message: 'Chunk received' });
                }

                // ===== LAST CHUNK → assemble file =====
                log(`[Upload] All chunks received. Assembling: ${filename}`);

                // Decide final directory
                let targetDir = setting.savefolder;
                if (setting.autoOrganise) {
                const category = getFileCategory(filename);
                targetDir = path.join(setting.savefolder, category);
                fs.ensureDirSync(targetDir);
                log(`[Upload] Auto-organise → ${category}/`);
                }

                // Unique final name
                const { fullPath, finalName } = getUniqueFilePath(targetDir, filename);

                // Merge all chunks
                const writeStream = fs.createWriteStream(fullPath);

                for (let i = 1; i <= totalChunks; i++) {
                const chunkFile = path.join(fileChunkDir, `chunk_${i}`);
                if (!fs.existsSync(chunkFile)) {
                    errlog(`Missing chunk ${i}`)
                }
                let data
                try {
                    data = fs.readFileSync(chunkFile);
                } catch (error) {
                    errlog('[UPLOAD ERR] err at reading chunk err:', error.message)
                }
                writeStream.write(data);
                }
                writeStream.end();

                // Wait until writing is finished
                await new Promise((resolve, reject) => {
                writeStream.on('finish', resolve);
                writeStream.on('error', reject);
                });

                // Clean up chunks
                try {
                    fs.removeSync(fileChunkDir);
                } catch (error) {
                    errlog('[UPLOAD ERR] fail to remove uload chunk dir, ERR:', error.message)
                }

                log(`[UPLOAD ROUTE] Success: ${finalName}, save to ${fullPath}`);

                // Emit success
                const payload = {
                id: identifier,
                originalName: filename,
                finalName,
                path: fullPath,
                size: totalSize
                };
                try {
                    recent.insert({data: new Date().toISOString(), name: finalName, ...payload})
                    recent.saveData()
                } catch (error) {
                    errlog('[DB ERR] fail to save trnsfer', error.message)
                }
                appsocket.emit('upload:success', payload);
                lansocket.emit('upload:success', payload); // also notify local UI
                isontranfer = false
                res.status(200).json({
                    success: true,
                    message: 'File uploaded successfully',
                    file: payload
                });

            } catch (err) {
                isontranfer = false
                errlog('[UPLOAD ERR] revice error, Error:', err.stack);

                appsocket.emit('upload:error', {
                    name: req.body.resumableFilename || 'unknown',
                    error: err.message
                });

                res.status(500).json({ success: false, error: err.message });
            }
        });
        // ========== TEST CHUNK (needed for resume) ==========
        lanapp.get('/upload-file', (req, res) => {
            const identifier = req.query.resumableIdentifier;
            const chunkNumber = req.query.resumableChunkNumber;

            const chunkfile = path.resolve(chunkpath, identifier, `chunk_${chunkNumber}`);

            if (fs.existsSync(chunkfile)) {
                // Chunk already exists → tell Resumable.js to skip it
                return res.status(200).send('OK');
            } else {
                // Chunk missing → Resumable.js will re-upload it
                return res.status(204).send('Not found');
            }
        });

        lanapp.use((req, res, next) =>{
            try {
                return res.status(404).sendFile(path.resolve('views', 'lan', '404.html'))
            } catch (error) {
                next(error)
            }
        })

        lanapp.use((err, req, res, next) =>{
            try {
                errlog('[LAN APP] receive error', (err.message || err.stack || err))
                return res.status(404).sendFile(path.resolve('views', 'lan', '500.html'))
            } catch (error) {
                errlog('[LAN APP] error at error middle were')
                return res.status(500).send('')
            }
        })
        win.show() 
    } catch (error) {
        errlog('[APP ROUTE] An error Occur Stack: ', error.stack)
    }
})
process.on('exit', async (code)=>{ 
    if ((code === 1 || code === '1') && win.isDestroyed() === false ) {
        await win.dialog.error('Unespected Error. close with code 0x01', 'Xender Lite')
       setTimeout(() => {
            win.close()
        }, 790);
    }
});
const procode = ['unhandledRejection', 'uncaughtException', 'rejectionHandled'];
procode.forEach(code => {process.on(code, (err) =>{})});