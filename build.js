process.title = 'Xender Lite -  Building Script '
console.log('Importing Modules')
const fs = require('fs-extra');
const path = require('path');
const {rcedit}= require('rcedit');
const child_process = require('child_process');
const command = 'pkg . --fallback-to-source'
const savepath = path.resolve('dist', 'Xender Lite')

const copyfolders = [
    'static/',
    'views/',
    'res/',
    'license/',
    'bin/',
    'CHANGELOG.md',
    'LICENSE.txt',
    'package.json',
    'README.md',
]
const runtimename = 'runtime.exe'
console.log('Running compilling command', '"'+ command+'"')
child_process.exec(command, async (err, output) =>{
    if (err) {
        console.log('[PKG ERR] fail to compile app error:', err)
        setTimeout(() => {process.exit(1)}, 1200);
        return
    }
    console.log(output, '\n')
    console.log('[PKG] Compilling successfull at "'+savepath+'" directory.\n')
    console.log('[APP] Renaming the .exe to app.\n')
    try {
        fs.renameSync(path.resolve(savepath, 'Xender Lite.exe'), path.resolve(savepath, runtimename))
    } catch (error) {
        console.log('[APP ERR] fail to rename to ', runtimename, 'err:', error.message, '\n')
        console.log('[APP] existing in 1s')
        setTimeout(() => {
            process.exit(1)
        }, 1000);
    }
    console.log('[COPY] Copying neccesary file to '+ savepath+'\n')
    for (const file of copyfolders){
        fs.ensureDirSync(savepath)
        try {
            console.log('[COPY] Copying ', file, 'to', path.normalize(savepath)+file)
            await fs.copy(path.resolve(file), path.resolve(savepath, file))
            console.log('[COPY]', file, 'copyied to', path.resolve(savepath, file))
        } catch (error) {
            console.error('[COPY ERR] fail to copy', file, 'MSG:', error.message)
        }
            
    }
    await rcedit(path.resolve(savepath, runtimename), {
    'icon': 'res/icon.ico',
    'file-version': '2.0.0',
    'version-string': {
      Comments: 'Xender Lite JavaScript Runtime',
      FileVersion: '2.0.0',
      ProductVersion: '2.0.0',
      FileDescription: 'Xender Lite - A fast file sharing app between devices on the same network.',
      InternalFilename: 'Xender Lite Runtime',
      OriginalFilename: 'Xender Lite Runtime',
      ProductName: 'Xender Lite - APP Runtime',
    },
    'requestedExecutionLevel': 'asInvoker',
    'subsystem': 'windows' // This makes it run without console
    }, function (err) {
    if (err) {
        console.error('[RCD ERR] Error editing exe:', err.stack);
    } else {
        console.log('[RCD] app data updated sucessfully. \n');
    }
    });
    /**
     * using rcedit
     */
    /**
     * if you want a full no terminal display even for a flash
     * add an exe warapper using cmd or powershel or even (c or cpp)
     * for full non terminal display
     * in my case i am using cmd with bat-to-exe converter.
     */
    const startcmdscript = `
                
        @echo off
        setlocal

        title Xender Lite Launcher 

        :: Get the directory where this launcher is located
        set "APP_DIR=%~dp0"
        set "APP_EXE=%APP_DIR%${runtimename}"

        :: Check whether ${runtimename} exists
        if exist "%APP_EXE%" (
            start "" /b /min "%APP_EXE%"
            exit /b 1
        )

        :: Show an error dialog using PowerShell
        powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
        "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show('The application file app.exe was not found. '\n'nPlease reinstall the application or restore the missing file.', 'Application Error', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error)"

        exit /b 1
    `;
    fs.writeFileSync(path.resolve(savepath, 'Xender Lite.cmd'), startcmdscript)
    console.log('\nCompilling finish, closing in 3s')
    setTimeout(() => {
        process.exit(0)
    }, 4500);
})