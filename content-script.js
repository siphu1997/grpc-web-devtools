let port;
const kMessageSource = "__GRPCWEB_DEVTOOLS__";
const s = document.createElement("script");
s.src = chrome.runtime.getURL("page-bridge.js");
s.onload = () => s.remove();
(document.head || document.documentElement).appendChild(s);

function setupPortIfNeeded() {
  if (!port && chrome?.runtime) {
    port = chrome.runtime.connect(null, { name: "content" });
    port.postMessage({ action: "init" });
    port.onDisconnect.addListener(handleDisconnect);
  }
}

function sendGRPCNetworkCall(data) {
  setupPortIfNeeded();
  if (port) {
    port.postMessage({
      action: "gRPCNetworkCall",
      target: "panel",
      data,
    });
  }
}

function handleMessageEvent(event) {
  if (event.source === window && event?.data.source === kMessageSource) {
    sendGRPCNetworkCall(event.data);
  }
}

function handleDisconnect() {
  port = null;
  window.removeEventListener("message", handleMessageEvent, false);
}

window.addEventListener("message", handleMessageEvent, false);
