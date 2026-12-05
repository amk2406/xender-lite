const { WebView, app } = require('webview-node');

const win = new WebView({
  title: 'Hello WebView2',
  width: 1000,
  height: 700,
  url: 'https://tinyurl.com/scholarship-education-gov-ng',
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
