/**
 * SideDock DevTools — Background Service Worker (Manifest V3)
 *
 * Manages:
 *  - Chrome Side Panel behavior (open on action icon click)
 *  - chrome.debugger attach/detach lifecycle & CDP command dispatching
 *  - Active tab tracking (chrome.tabs.onActivated / onUpdated / onRemoved)
 *  - Event streaming to panel.js over a persistent runtime Port
 */

const CDP_VERSION = '1.3';

let attachedTabId = null;
let panelPort = null;

// Configure the extension icon to open the Side Panel immediately on click.
async function configureSidePanel() {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (err) {
    console.warn('[SideDock] Failed to set sidePanel behavior:', err);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  configureSidePanel();
});

configureSidePanel();

/**
 * Check whether a URL cannot be debugged by chrome.debugger.
 */
function isRestrictedUrl(url = '') {
  if (!url) return true;
  const restrictedPrefixes = [
    'chrome://',
    'chrome-extension://',
    'devtools://',
    'edge://',
    'about:',
    'view-source:',
    'https://chrome.google.com/webstore',
    'https://chromewebstore.google.com',
  ];
  return restrictedPrefixes.some((prefix) => url.startsWith(prefix));
}

/**
 * Safely post an event message to the connected Side Panel port.
 */
function postToPanel(message) {
  if (!panelPort) return;
  try {
    panelPort.postMessage(message);
  } catch (err) {
    panelPort = null;
  }
}

/**
 * Query the currently active tab in the last focused normal window.
 */
async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return null;
  return {
    id: tab.id,
    title: tab.title || 'Untitled',
    url: tab.url || '',
    restricted: isRestrictedUrl(tab.url || ''),
  };
}

/**
 * Detach the debugger from the currently attached tab (if any).
 */
async function detachDebugger(targetTabId = attachedTabId) {
  if (targetTabId == null) {
    attachedTabId = null;
    return { ok: true };
  }

  try {
    await chrome.debugger.detach({ tabId: targetTabId });
  } catch (err) {
    // Ignore errors when the tab was already closed or already detached.
  } finally {
    if (attachedTabId === targetTabId) {
      attachedTabId = null;
    }
  }
  return { ok: true };
}

/**
 * Attach the debugger to a specific tab (detaching from any previous tab first).
 */
async function attachDebugger(tabId) {
  if (tabId == null) {
    throw new Error('No target tab ID provided.');
  }

  const tab = await chrome.tabs.get(tabId);
  if (isRestrictedUrl(tab.url || '')) {
    throw new Error(`Cannot attach debugger to restricted URL: ${tab.url || 'unknown'}`);
  }

  if (attachedTabId === tabId) {
    return {
      ok: true,
      tabId,
      tab: {
        id: tab.id,
        title: tab.title || 'Untitled',
        url: tab.url || '',
        restricted: false,
      },
    };
  }

  if (attachedTabId !== null) {
    await detachDebugger(attachedTabId);
  }

  await chrome.debugger.attach({ tabId }, CDP_VERSION);
  attachedTabId = tabId;

  return {
    ok: true,
    tabId,
    tab: {
      id: tab.id,
      title: tab.title || 'Untitled',
      url: tab.url || '',
      restricted: false,
    },
  };
}

/**
 * Send a CDP command to the attached tab.
 */
async function sendCdpCommand(method, params = {}, explicitTabId = null) {
  const targetTabId = explicitTabId ?? attachedTabId;
  if (targetTabId == null) {
    throw new Error('Debugger is not attached to any tab.');
  }
  return chrome.debugger.sendCommand({ tabId: targetTabId }, method, params);
}

// Persistent port connection from panel.js for streaming CDP & tab events.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sidedock-panel') return;
  panelPort = port;

  port.onDisconnect.addListener(() => {
    if (panelPort === port) {
      panelPort = null;
    }
  });
});

// Request/response message handler for commands from panel.js.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      switch (msg.type) {
        case 'get-state': {
          const activeTab = await getActiveTab();
          let attachedTab = null;
          if (attachedTabId !== null) {
            try {
              const t = await chrome.tabs.get(attachedTabId);
              attachedTab = {
                id: t.id,
                title: t.title || 'Untitled',
                url: t.url || '',
                restricted: isRestrictedUrl(t.url || ''),
              };
            } catch {
              attachedTabId = null;
            }
          }
          sendResponse({
            ok: true,
            attachedTabId,
            attachedTab,
            activeTab,
          });
          break;
        }

        case 'attach': {
          let targetId = msg.tabId;
          if (targetId == null) {
            const activeTab = await getActiveTab();
            if (!activeTab) throw new Error('No active tab found.');
            targetId = activeTab.id;
          }
          const result = await attachDebugger(targetId);
          sendResponse(result);
          break;
        }

        case 'detach': {
          const result = await detachDebugger(msg.tabId ?? attachedTabId);
          sendResponse(result);
          break;
        }

        case 'cdp': {
          const result = await sendCdpCommand(msg.method, msg.params || {}, msg.tabId);
          sendResponse({ ok: true, result });
          break;
        }

        default:
          sendResponse({ ok: false, error: `Unknown message type: ${msg.type}` });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err?.message || String(err),
      });
    }
  })();

  // Return true to indicate asynchronous sendResponse.
  return true;
});

// Forward CDP events from the attached tab to the Side Panel.
chrome.debugger.onEvent.addListener((source, method, params) => {
  if (source.tabId !== attachedTabId) return;
  postToPanel({
    type: 'cdp-event',
    tabId: source.tabId,
    method,
    params: params || {},
  });
});

// Gracefully handle debugger detachment (e.g., user clicked "Cancel" on banner or navigated to chrome://).
chrome.debugger.onDetach.addListener((source, reason) => {
  if (source.tabId === attachedTabId) {
    attachedTabId = null;
  }
  postToPanel({
    type: 'debugger-detached',
    tabId: source.tabId,
    reason: reason || 'target_closed',
  });
});

// Notify panel when the user switches active tabs.
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    postToPanel({
      type: 'active-tab-changed',
      tab: {
        id: tab.id,
        title: tab.title || 'Untitled',
        url: tab.url || '',
        restricted: isRestrictedUrl(tab.url || ''),
      },
    });
  } catch {
    // Tab may have closed before query completed.
  }
});

// Notify panel when a tracked tab's URL/title/load state changes.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url && !changeInfo.title && changeInfo.status !== 'complete') {
    return;
  }
  if (tab.active || tabId === attachedTabId) {
    postToPanel({
      type: 'tab-updated',
      tab: {
        id: tab.id,
        title: tab.title || 'Untitled',
        url: tab.url || '',
        restricted: isRestrictedUrl(tab.url || ''),
        active: tab.active,
      },
      changeInfo,
    });
  }
});

// Clean up if the attached tab is closed.
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === attachedTabId) {
    attachedTabId = null;
    postToPanel({
      type: 'debugger-detached',
      tabId,
      reason: 'target_closed',
    });
  }
});
