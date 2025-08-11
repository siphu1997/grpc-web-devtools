// background.js (Manifest V3 service worker)
// Bridges two long-lived ports per tab: "panel" (DevTools) <-> "content" (content script)
// The service worker stays alive while a port is connected.

/* global chrome */

// Use a Map for easier cleanup/iteration
// connections: Map<tabId, { panel?: chrome.runtime.Port, content?: chrome.runtime.Port }>
const connections = new Map();

/**
 * Get or create the connection bucket for a tabId.
 * @param {number} tabId
 * @returns {{panel?: chrome.runtime.Port, content?: chrome.runtime.Port}}
 */
function getBucket(tabId) {
  let bucket = connections.get(tabId);
  if (!bucket) {
    bucket = {};
    connections.set(tabId, bucket);
  }
  return bucket;
}

/**
 * Resolve a tabId for a given port + optional message.tabId fallback.
 * - DevTools ports usually **don’t** have sender.tab, so we expect an "init" message with tabId.
 */
function resolveTabId(port, message) {
  if (port?.sender?.tab?.id >= 0) return port.sender.tab.id;
  if (typeof message?.tabId === 'number' && message.tabId >= 0) return message.tabId;
  return undefined;
}

// MV3: Service worker starts on events. This keeps it alive while ports are connected.
chrome.runtime.onConnect.addListener((port) => {
  // Only accept the two channel names we route between.
  if (port.name !== 'panel' && port.name !== 'content') return;

  /**
   * Handle all messages from this port.
   */
  function onPortMessage(message) {
    const tabId = resolveTabId(port, message);
    if (tabId === undefined) {
      // We can't associate this message with a tab yet. Expect "init" with tabId from DevTools.
      if (message?.action !== 'init') {
        // Optionally, you can log or ignore silently:
        console.warn('[grpc-web-devtools] Missing tabId; send {action:"init", tabId} first.');
      }
      return;
    }

    // First-time init: store this port under the tab bucket
    if (message?.action === 'init') {
      const bucket = getBucket(tabId);
      bucket[port.name] = port; // port.name is 'panel' or 'content'
      return;
    }

    // Relay to the other side if target is provided and exists
    if (message?.target) {
      const bucket = connections.get(tabId);
      if (!bucket) return;
      const targetPort = bucket[message.target]; // 'panel' or 'content'
      if (targetPort) {
        try {
          targetPort.postMessage(message);
        } catch (err) {
          // Target may have disconnected; clean up
          console.warn('[grpc-web-devtools] postMessage failed:', err);
        }
      }
    }
  }

  port.onMessage.addListener(onPortMessage);

  // Cleanup when this port disconnects
  port.onDisconnect.addListener((p) => {
    try {
      p.onMessage.removeListener(onPortMessage);
    } catch (_) {}

    // Remove this port from any tab bucket it belongs to
    for (const [tabId, bucket] of connections) {
      if (bucket[port.name] === p) {
        delete bucket[port.name];
        if (!bucket.panel && !bucket.content) {
          connections.delete(tabId);
        }
        break;
      }
    }
  });
});

// Extra hygiene: when a tab closes, drop its bucket
chrome.tabs?.onRemoved.addListener((tabId) => {
  connections.delete(tabId);
});

// Optional: helps with debugging service worker lifecycle in MV3
chrome.runtime.onInstalled.addListener(() => {
  console.log('[grpc-web-devtools] installed');
});
