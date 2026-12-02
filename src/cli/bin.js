const { WebView, app } = require('webview-node');

const win = new WebView({
  title: 'Hello WebView2',
  width: 1000,
  height: 700,
  url: 'http://127.0.0.1:5500/pages/views/app/index.html',
});

win.on('ready', () => {
  console.log('Window is ready');
});

win.on('closed', () => {
  console.log('Window closed');
});

// Creating the object does not open a window; show it explicitly.
win.show();

app.on('all-closed', () => {
  console.log('No windows left – exit');
  process.exit(0);
});
