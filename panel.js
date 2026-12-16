/**
 * SideDock DevTools — Side Panel Controller & CDP Client
 *
 * Pure ES2022+ vanilla JavaScript, zero external dependencies.
 * Communicates with background.js via runtime messages (commands)
 * and a persistent runtime Port (CDP events & tab lifecycle).
 */

(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Device Emulation Presets
  // ---------------------------------------------------------------------------
  const DEVICE_PRESETS = {
    responsive: null,
    mobile: {
      label: 'Mobile',
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
      touch: true,
    },
    'foldable-cover': {
      label: 'Foldable Cover',
      width: 374,
      height: 832,
      deviceScaleFactor: 3,
      mobile: true,
      touch: true,
    },
    'foldable-inner': {
      label: 'Foldable Inner / Tablet',
      width: 768,
      height: 1024,
      deviceScaleFactor: 2,
      mobile: true,
      touch: true,
    },
    'desktop-hd': {
      label: 'Desktop HD',
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
      touch: false,
    },
  };

  // Priority CSS properties shown in Computed Styles when filter is empty.
  const KEY_COMPUTED_PROPS = new Set([
    'display',
    'position',
    'width',
    'height',
    'box-sizing',
    'margin-top',
    'margin-right',
    'margin-bottom',
    'margin-left',
    'padding-top',
    'padding-right',
    'padding-bottom',
    'padding-left',
    'font-family',
    'font-size',
    'font-weight',
    'line-height',
    'color',
    'background-color',
    'flex-direction',
    'justify-content',
    'align-items',
    'gap',
    'grid-template-columns',
    'z-index',
    'overflow',
    'opacity',
  ]);

  // ---------------------------------------------------------------------------
  // Application State
  // ---------------------------------------------------------------------------
  const state = {
    attachedTabId: null,
    attachedTab: null,
    activeTab: null,
    isAttaching: false,
    autoReattach: false,
    inspectMode: false,

    activeMainTab: 'elements',
    currentPreset: 'responsive',
    lastDevicePreset: 'mobile',
    isRotated: false,

    // Elements Inspector state
    domRootId: null,
    domNodes: new Map(),
    expandedNodeIds: new Set(),
    styleSheetSources: new Map(),
    selectedNodeId: null,
    inlineStyleSheetId: null,
    inlineStyleRange: null,
    inlineProperties: [],
    matchedRules: [],
    computedStyles: [],

    // Console state
    consoleEntries: [],
    consoleFilterText: '',
    consoleFilterLevel: 'all',
    consoleErrorCount: 0,
    replHistory: [],
    replHistoryIndex: -1,

    // Network state
    networkRequests: new Map(),
    networkOrder: [],
    networkFilter: 'all',
    selectedRequestId: null,
    drawerTab: 'headers',
  };

  let port = null;
  let viewportPollTimer = null;

  // ---------------------------------------------------------------------------
  // DOM References
  // ---------------------------------------------------------------------------
  const dom = {
    btnInspect: document.getElementById('btn-inspect'),
    btnDeviceToggle: document.getElementById('btn-device-toggle'),
    connectionBadge: document.getElementById('connection-badge'),
    connectionLabel: document.getElementById('connection-label'),
    chkAutoReattach: document.getElementById('chk-auto-reattach'),
    btnAttach: document.getElementById('btn-attach'),

    tabBanner: document.getElementById('tab-banner'),
    tabBannerText: document.getElementById('tab-banner-text'),
    btnSwitchTab: document.getElementById('btn-switch-tab'),

    errorBanner: document.getElementById('error-banner'),
    errorBannerText: document.getElementById('error-banner-text'),
    btnDismissError: document.getElementById('btn-dismiss-error'),

    selectPreset: document.getElementById('select-preset'),
    viewportDims: document.getElementById('viewport-dims'),
    viewportDpr: document.getElementById('viewport-dpr'),
    btnRotate: document.getElementById('btn-rotate'),
    btnResetViewport: document.getElementById('btn-reset-viewport'),

    tabButtons: document.querySelectorAll('.tab-btn'),
    tabPanels: document.querySelectorAll('.tab-panel'),
    badgeConsoleErrors: document.getElementById('badge-console-errors'),
    badgeNetworkCount: document.getElementById('badge-network-count'),

    // Elements
    elementsEmpty: document.getElementById('elements-empty'),
    elementsTreeSection: document.getElementById('elements-tree-section'),
    domTree: document.getElementById('dom-tree'),
    btnRefreshDom: document.getElementById('btn-refresh-dom'),
    elementsContent: document.getElementById('elements-content'),
    btnEmptyInspect: document.getElementById('btn-empty-inspect'),
    elementBreadcrumb: document.getElementById('element-breadcrumb'),
    elementSelector: document.getElementById('element-selector'),
    elementSize: document.getElementById('element-size'),
    btnRefreshElement: document.getElementById('btn-refresh-element'),
    inlineStylesList: document.getElementById('inline-styles-list'),
    btnAddStyle: document.getElementById('btn-add-style'),
    matchedRulesList: document.getElementById('matched-rules-list'),
    inputComputedFilter: document.getElementById('input-computed-filter'),
    computedStylesList: document.getElementById('computed-styles-list'),

    // Box Model
    bmMarginTop: document.getElementById('bm-margin-top'),
    bmMarginRight: document.getElementById('bm-margin-right'),
    bmMarginBottom: document.getElementById('bm-margin-bottom'),
    bmMarginLeft: document.getElementById('bm-margin-left'),
    bmBorderTop: document.getElementById('bm-border-top'),
    bmBorderRight: document.getElementById('bm-border-right'),
    bmBorderBottom: document.getElementById('bm-border-bottom'),
    bmBorderLeft: document.getElementById('bm-border-left'),
    bmPaddingTop: document.getElementById('bm-padding-top'),
    bmPaddingRight: document.getElementById('bm-padding-right'),
    bmPaddingBottom: document.getElementById('bm-padding-bottom'),
    bmPaddingLeft: document.getElementById('bm-padding-left'),
    bmContent: document.getElementById('bm-content'),

    // Console
    inputConsoleFilter: document.getElementById('input-console-filter'),
    consoleLevelPills: document.getElementById('console-level-pills'),
    btnClearConsole: document.getElementById('btn-clear-console'),
    consoleOutput: document.getElementById('console-output'),
    inputRepl: document.getElementById('input-repl'),

    // Network
    networkFilterPills: document.getElementById('network-filter-pills'),
    btnClearNetwork: document.getElementById('btn-clear-network'),
    networkTbody: document.getElementById('network-tbody'),
    networkDrawer: document.getElementById('network-drawer'),
    networkDrawerBody: document.getElementById('network-drawer-body'),
    btnCloseDrawer: document.getElementById('btn-close-drawer'),
    drawerTabs: document.querySelectorAll('.drawer-tab'),
  };

  // ---------------------------------------------------------------------------
  // Background Messaging & CDP Dispatcher
  // ---------------------------------------------------------------------------
  function sendBgMessage(payload) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response) {
          reject(new Error('No response from background service worker.'));
          return;
        }
        if (!response.ok) {
          reject(new Error(response.error || 'Unknown background error.'));
          return;
        }
        resolve(response);
      });
    });
  }

  /**
   * Execute a Chrome DevTools Protocol command on the currently attached tab.
   */
  async function cdp(method, params = {}) {
    const res = await sendBgMessage({ type: 'cdp', method, params });
    return res.result;
  }

  function connectPort() {
    port = chrome.runtime.connect({ name: 'sidedock-panel' });
    port.onMessage.addListener(handleBackgroundEvent);
    port.onDisconnect.addListener(() => {
      port = null;
      // Reconnect quietly in case the MV3 Service Worker restarted.
      setTimeout(connectPort, 500);
    });
  }

  function showError(message) {
    dom.errorBannerText.textContent = message;
    dom.errorBanner.classList.remove('hidden');
  }

  function hideError() {
    dom.errorBanner.classList.add('hidden');
  }

  // ---------------------------------------------------------------------------
  // Debugger Lifecycle & Tab Switching
  // ---------------------------------------------------------------------------
  function updateConnectionUI() {
    const badge = dom.connectionBadge;
    badge.classList.remove('status-attached', 'status-attaching', 'status-detached', 'status-restricted');

    if (state.isAttaching) {
      badge.classList.add('status-attaching');
      dom.connectionLabel.textContent = 'Attaching...';
      dom.btnAttach.textContent = 'Attach';
      dom.btnAttach.disabled = true;
    } else if (state.attachedTabId !== null) {
      badge.classList.add('status-attached');
      dom.connectionLabel.textContent = 'Attached';
      dom.btnAttach.textContent = 'Detach';
      dom.btnAttach.classList.remove('action-primary');
      dom.btnAttach.classList.add('action-danger');
      dom.btnAttach.disabled = false;
    } else if (state.activeTab?.restricted) {
      badge.classList.add('status-restricted');
      dom.connectionLabel.textContent = 'Restricted';
      dom.btnAttach.textContent = 'Attach';
      dom.btnAttach.classList.add('action-primary');
      dom.btnAttach.classList.remove('action-danger');
      dom.btnAttach.disabled = false;
    } else {
      badge.classList.add('status-detached');
      dom.connectionLabel.textContent = 'Detached';
      dom.btnAttach.textContent = 'Attach';
      dom.btnAttach.classList.add('action-primary');
      dom.btnAttach.classList.remove('action-danger');
      dom.btnAttach.disabled = false;
    }

    // Show tab-mismatch banner if attached to a different tab than the active one.
    if (
      state.attachedTabId !== null &&
      state.activeTab &&
      state.activeTab.id !== state.attachedTabId
    ) {
      const title = state.activeTab.title || state.activeTab.url || 'New Tab';
      dom.tabBannerText.textContent = `Active tab: ${title}`;
      dom.tabBanner.classList.remove('hidden');
    } else {
      dom.tabBanner.classList.add('hidden');
    }

    dom.btnInspect.setAttribute('aria-pressed', String(state.inspectMode));
    dom.btnInspect.classList.toggle('active', state.inspectMode);
  }

  /**
   * Enable all required CDP domains immediately after attaching.
   */
  async function enableCdpDomains() {
    await Promise.all([
      cdp('Page.enable'),
      cdp('DOM.enable'),
      cdp('CSS.enable'),
      cdp('Overlay.enable'),
      cdp('Runtime.enable'),
      cdp('Log.enable'),
      cdp('Network.enable'),
    ]);
    await Promise.all([refreshViewportReadout(), loadDomTree()]);
  }

  async function attachToTab(tabId = state.activeTab?.id) {
    if (state.isAttaching) return false;
    hideError();
    state.isAttaching = true;
    updateConnectionUI();

    try {
      const res = await sendBgMessage({ type: 'attach', tabId });
      state.attachedTabId = res.tabId;
      state.attachedTab = res.tab;
      state.isAttaching = false;
      await enableCdpDomains();
      updateConnectionUI();
      return true;
    } catch (err) {
      state.isAttaching = false;
      state.attachedTabId = null;
      state.attachedTab = null;
      updateConnectionUI();
      showError(err.message);
      return false;
    }
  }

  async function detachDebugger() {
    state.inspectMode = false;
    try {
      await sendBgMessage({ type: 'detach' });
    } catch {
      // Ignore detach errors.
    }
    state.attachedTabId = null;
    state.attachedTab = null;
    state.domRootId = null;
    state.domNodes.clear();
    state.expandedNodeIds.clear();
    state.styleSheetSources.clear();
    state.selectedNodeId = null;
    renderElementsEmpty();
    resetViewportDisplay();
    updateConnectionUI();
  }

  async function ensureAttached() {
    if (state.attachedTabId !== null) return true;
    return attachToTab(state.activeTab?.id);
  }

  async function switchToActiveTab() {
    if (!state.activeTab) return;
    if (state.activeTab.restricted) {
      showError(`Cannot inspect restricted page: ${state.activeTab.url}`);
      return;
    }
    state.inspectMode = false;
    state.domRootId = null;
    state.domNodes.clear();
    state.expandedNodeIds.clear();
    state.styleSheetSources.clear();
    state.selectedNodeId = null;
    renderElementsEmpty();
    await attachToTab(state.activeTab.id);
  }

  async function syncInitialState() {
    try {
      const res = await sendBgMessage({ type: 'get-state' });
      state.attachedTabId = res.attachedTabId;
      state.attachedTab = res.attachedTab;
      state.activeTab = res.activeTab;
      if (state.attachedTabId !== null) {
        await enableCdpDomains();
      }
      updateConnectionUI();
    } catch (err) {
      showError(err.message);
    }
  }

  // ---------------------------------------------------------------------------
  // Background Event Router
  // ---------------------------------------------------------------------------
  function handleBackgroundEvent(msg) {
    switch (msg.type) {
      case 'debugger-detached': {
        if (msg.tabId === state.attachedTabId || state.attachedTabId === null) {
          state.attachedTabId = null;
          state.attachedTab = null;
          state.inspectMode = false;
          resetViewportDisplay();
          updateConnectionUI();
          if (msg.reason && msg.reason !== 'canceled_by_user' && msg.reason !== 'target_closed') {
            showError(`Debugger detached (${msg.reason}).`);
          }
        }
        break;
      }

      case 'active-tab-changed': {
        state.activeTab = msg.tab;
        if (
          state.autoReattach &&
          state.attachedTabId !== null &&
          msg.tab &&
          msg.tab.id !== state.attachedTabId &&
          !msg.tab.restricted
        ) {
          switchToActiveTab();
        } else {
          updateConnectionUI();
        }
        break;
      }

      case 'tab-updated': {
        if (state.activeTab && msg.tab.id === state.activeTab.id) {
          state.activeTab = msg.tab;
        }
        if (msg.tab.id === state.attachedTabId) {
          state.attachedTab = msg.tab;
          if (msg.changeInfo?.status === 'complete') {
            refreshViewportReadout();
          }
        }
        updateConnectionUI();
        break;
      }

      case 'cdp-event':
        handleCdpEvent(msg.method, msg.params || {});
        break;
    }
  }

  function handleCdpEvent(method, params) {
    switch (method) {
      // Viewport live resize
      case 'Page.frameResized':
      case 'Page.loadEventFired':
        scheduleViewportRefresh();
        break;

      // DOM Tree & Stylesheets
      case 'DOM.setChildNodes':
        onDomSetChildNodes(params);
        break;

      case 'DOM.documentUpdated':
        onDomDocumentUpdated();
        break;

      case 'CSS.styleSheetAdded':
        onStyleSheetAdded(params.header);
        break;

      // Element Picker
      case 'Overlay.inspectNodeRequested':
        onNodeInspected(params.backendNodeId);
        break;

      case 'Overlay.inspectModeCanceled':
        state.inspectMode = false;
        updateConnectionUI();
        break;

      // Console & Runtime
      case 'Runtime.consoleAPICalled':
        onConsoleApiCalled(params);
        break;

      case 'Runtime.exceptionThrown':
        onRuntimeException(params);
        break;

      case 'Log.entryAdded':
        onLogEntryAdded(params);
        break;

      // Network
      case 'Network.requestWillBeSent':
        onNetworkRequestWillBeSent(params);
        break;

      case 'Network.responseReceived':
        onNetworkResponseReceived(params);
        break;

      case 'Network.loadingFinished':
        onNetworkLoadingFinished(params);
        break;

      case 'Network.loadingFailed':
        onNetworkLoadingFailed(params);
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Responsive Device Toolbar & Live Viewport Readout
  // ---------------------------------------------------------------------------
  function resetViewportDisplay() {
    dom.viewportDims.textContent = '-- \u00d7 --';
    dom.viewportDpr.textContent = 'DPR --';
  }

  function scheduleViewportRefresh() {
    if (viewportPollTimer) clearTimeout(viewportPollTimer);
    viewportPollTimer = setTimeout(refreshViewportReadout, 80);
  }

  async function refreshViewportReadout() {
    if (state.attachedTabId === null) return;
    try {
      const evalRes = await cdp('Runtime.evaluate', {
        expression: '({ width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio })',
        returnByValue: true,
      });
      const val = evalRes?.result?.value;
      if (val) {
        dom.viewportDims.textContent = `${val.width} \u00d7 ${val.height}`;
        dom.viewportDpr.textContent = `DPR ${Number(val.dpr).toFixed(val.dpr % 1 === 0 ? 0 : 1)}`;
      }
    } catch {
      // Tab may be navigating; ignore transient errors.
    }
  }

  async function applyDevicePreset(presetKey, rotated = false) {
    if (!(await ensureAttached())) return;

    state.currentPreset = presetKey;
    state.isRotated = rotated;
    dom.selectPreset.value = presetKey;

    const preset = DEVICE_PRESETS[presetKey];
    if (!preset) {
      // Responsive (Native Window): clear overrides so dragging Side Panel resizes naturally.
      await cdp('Emulation.clearDeviceMetricsOverride');
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
      dom.btnDeviceToggle.setAttribute('aria-pressed', 'false');
      await refreshViewportReadout();
      return;
    }

    state.lastDevicePreset = presetKey;
    const width = rotated ? preset.height : preset.width;
    const height = rotated ? preset.width : preset.height;

    await cdp('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: preset.deviceScaleFactor,
      mobile: preset.mobile,
    });
    await cdp('Emulation.setTouchEmulationEnabled', {
      enabled: preset.touch,
    });

    dom.btnDeviceToggle.setAttribute('aria-pressed', 'true');
    dom.viewportDims.textContent = `${width} \u00d7 ${height}`;
    dom.viewportDpr.textContent = `DPR ${preset.deviceScaleFactor}`;
  }

  async function rotateOrientation() {
    if (state.currentPreset === 'responsive') {
      // If currently responsive, switch to last device preset rotated or toggle mobile.
      await applyDevicePreset(state.lastDevicePreset, !state.isRotated);
      return;
    }
    await applyDevicePreset(state.currentPreset, !state.isRotated);
  }

  async function resetViewport() {
    await applyDevicePreset('responsive', false);
  }

  // ---------------------------------------------------------------------------
  // Tab 1: Elements & Live CSS Inspector
  // ---------------------------------------------------------------------------
  async function toggleInspectMode(forceState = null) {
    const next = forceState !== null ? forceState : !state.inspectMode;
    if (!next) {
      state.inspectMode = false;
      updateConnectionUI();
      if (state.attachedTabId !== null) {
        try {
          await cdp('Overlay.setInspectMode', { mode: 'none', highlightConfig: {} });
        } catch {
          // Ignore if already detached.
        }
      }
      return;
    }

    if (!(await ensureAttached())) return;

    state.inspectMode = true;
    updateConnectionUI();

    try {
      await cdp('Overlay.setInspectMode', {
        mode: 'searchForNode',
        highlightConfig: {
          showInfo: true,
          showStyles: true,
          contentColor: { r: 111, g: 168, b: 220, a: 0.66 },
          paddingColor: { r: 147, g: 196, b: 125, a: 0.55 },
          borderColor: { r: 255, g: 229, b: 153, a: 0.66 },
          marginColor: { r: 246, g: 178, b: 107, a: 0.66 },
        },
      });
    } catch (err) {
      state.inspectMode = false;
      updateConnectionUI();
      showError(`Inspect failed: ${err.message}`);
    }
  }

  const NODE_HIGHLIGHT_CONFIG = {
    showInfo: true,
    showStyles: true,
    contentColor: { r: 111, g: 168, b: 220, a: 0.66 },
    paddingColor: { r: 147, g: 196, b: 125, a: 0.55 },
    borderColor: { r: 255, g: 229, b: 153, a: 0.66 },
    marginColor: { r: 246, g: 178, b: 107, a: 0.66 },
  };

  function renderElementsEmpty() {
    if (state.attachedTabId !== null && state.domRootId !== null) {
      dom.elementsEmpty.classList.add('hidden');
      dom.elementsTreeSection.classList.remove('hidden');
      dom.elementsTreeSection.classList.toggle('full-height', !state.selectedNodeId);
    } else {
      dom.elementsEmpty.classList.remove('hidden');
      dom.elementsTreeSection.classList.add('hidden');
      dom.domTree.innerHTML = '';
    }
    dom.elementsContent.classList.add('hidden');
  }

  function registerDomNode(node, parentId = null) {
    if (!node) return;
    if (parentId !== null) {
      node.parentId = parentId;
    }
    state.domNodes.set(node.nodeId, node);
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        registerDomNode(child, node.nodeId);
      }
    }
  }

  async function loadDomTree() {
    if (state.attachedTabId === null) return;
    try {
      const { root } = await cdp('DOM.getDocument', { depth: 2, pierce: true });
      if (!root) return;

      state.domRootId = root.nodeId;
      state.domNodes.clear();
      state.expandedNodeIds.clear();
      registerDomNode(root, null);

      state.expandedNodeIds.add(root.nodeId);
      for (const child of root.children || []) {
        if (child.nodeType === 1 && child.localName === 'html') {
          state.expandedNodeIds.add(child.nodeId);
          for (const sub of child.children || []) {
            if (sub.nodeType === 1 && sub.localName === 'body') {
              state.expandedNodeIds.add(sub.nodeId);
            }
          }
        }
      }

      dom.elementsEmpty.classList.add('hidden');
      dom.elementsTreeSection.classList.remove('hidden');
      dom.elementsTreeSection.classList.toggle('full-height', !state.selectedNodeId);
      renderDomTree();
    } catch {
      // Ignore if tab is navigating or detached.
    }
  }

  function onDomSetChildNodes(params) {
    const parent = state.domNodes.get(params.parentId);
    if (!parent) return;
    parent.children = params.nodes || [];
    for (const child of parent.children) {
      registerDomNode(child, parent.nodeId);
    }
    renderDomTree();
  }

  function onDomDocumentUpdated() {
    state.selectedNodeId = null;
    dom.elementsContent.classList.add('hidden');
    loadDomTree();
  }

  function onStyleSheetAdded(header) {
    if (!header?.styleSheetId) return;
    let label = '<style>';
    if (header.sourceURL) {
      try {
        const u = new URL(header.sourceURL);
        const segs = u.pathname.split('/').filter(Boolean);
        label = segs[segs.length - 1] || u.hostname;
      } catch {
        label = header.sourceURL;
      }
    } else if (header.origin === 'user-agent') {
      label = 'user agent stylesheet';
    }
    state.styleSheetSources.set(header.styleSheetId, label);
  }

  function expandPathToNode(nodeId) {
    let cur = state.domNodes.get(nodeId);
    while (cur && cur.parentId) {
      state.expandedNodeIds.add(cur.parentId);
      cur = state.domNodes.get(cur.parentId);
    }
  }

  function createDomNodeLabel(node, isExpanded, hasChildren) {
    const frag = document.createDocumentFragment();

    if (node.nodeType === 10) {
      const span = document.createElement('span');
      span.className = 'dom-doctype-node';
      span.textContent = `<!DOCTYPE ${node.name || 'html'}>`;
      frag.appendChild(span);
      return frag;
    }

    if (node.nodeType === 8) {
      const span = document.createElement('span');
      span.className = 'dom-comment-node';
      const txt = (node.nodeValue || '').trim().slice(0, 60);
      span.textContent = `<!-- ${txt} -->`;
      frag.appendChild(span);
      return frag;
    }

    if (node.nodeType === 3) {
      const span = document.createElement('span');
      span.className = 'dom-text-node';
      const txt = (node.nodeValue || '').trim().replace(/\s+/g, ' ');
      span.textContent = `"${txt.length > 70 ? txt.slice(0, 70) + '...' : txt}"`;
      frag.appendChild(span);
      return frag;
    }

    // Element node
    const tag = (node.localName || node.nodeName || 'div').toLowerCase();
    const openB = document.createElement('span');
    openB.className = 'dom-bracket';
    openB.textContent = '<';

    const tagEl = document.createElement('span');
    tagEl.className = 'dom-tag';
    tagEl.textContent = tag;
    frag.append(openB, tagEl);

    const attrs = node.attributes || [];
    for (let i = 0; i < attrs.length; i += 2) {
      const name = attrs[i];
      const val = attrs[i + 1] ?? '';
      const space = document.createTextNode(' ');
      const attrName = document.createElement('span');
      attrName.className = 'dom-attr-name';
      attrName.textContent = name;

      const eq = document.createElement('span');
      eq.className = 'dom-bracket';
      eq.textContent = '="';

      const attrVal = document.createElement('span');
      attrVal.className = 'dom-attr-val';
      attrVal.textContent = val.length > 40 ? val.slice(0, 40) + '...' : val;

      const closeQ = document.createElement('span');
      closeQ.className = 'dom-bracket';
      closeQ.textContent = '"';

      frag.append(space, attrName, eq, attrVal, closeQ);
    }

    const closeB = document.createElement('span');
    closeB.className = 'dom-bracket';
    closeB.textContent = hasChildren && !isExpanded ? '>...</' : '>';
    frag.appendChild(closeB);

    if (hasChildren && !isExpanded) {
      const endTag = document.createElement('span');
      endTag.className = 'dom-tag';
      endTag.textContent = tag;
      const endB = document.createElement('span');
      endB.className = 'dom-bracket';
      endB.textContent = '>';
      frag.append(endTag, endB);
    } else if (!hasChildren) {
      const endOpen = document.createElement('span');
      endOpen.className = 'dom-bracket';
      endOpen.textContent = '</';
      const endTag = document.createElement('span');
      endTag.className = 'dom-tag';
      endTag.textContent = tag;
      const endB = document.createElement('span');
      endB.className = 'dom-bracket';
      endB.textContent = '>';
      frag.append(endOpen, endTag, endB);
    }

    return frag;
  }

  function renderDomTree() {
    const root = state.domNodes.get(state.domRootId);
    if (!root) return;

    dom.domTree.innerHTML = '';

    const renderChildren = (nodes, depth) => {
      for (const node of nodes || []) {
        // Skip whitespace-only text nodes to keep tree compact.
        if (node.nodeType === 3 && !(node.nodeValue || '').trim()) {
          continue;
        }

        const hasChildren =
          node.nodeType === 1 &&
          ((node.children && node.children.length > 0) || (node.childNodeCount || 0) > 0);
        const isExpanded = state.expandedNodeIds.has(node.nodeId);

        const row = document.createElement('div');
        row.className = `dom-node-row${state.selectedNodeId === node.nodeId ? ' selected' : ''}`;
        row.style.paddingLeft = `${depth * 12 + 4}px`;
        row.dataset.nodeId = String(node.nodeId);

        if (hasChildren) {
          const toggle = document.createElement('span');
          toggle.className = 'dom-toggle';
          toggle.textContent = isExpanded ? '\u25be' : '\u25b8';
          toggle.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (state.expandedNodeIds.has(node.nodeId)) {
              state.expandedNodeIds.delete(node.nodeId);
              renderDomTree();
            } else {
              state.expandedNodeIds.add(node.nodeId);
              if (!node.children && node.childNodeCount > 0) {
                try {
                  await cdp('DOM.requestChildNodes', { nodeId: node.nodeId, depth: 1 });
                } catch {
                  // Ignore if node detached.
                }
              }
              renderDomTree();
            }
          });
          row.appendChild(toggle);
        } else {
          const spacer = document.createElement('span');
          spacer.className = 'dom-toggle-spacer';
          row.appendChild(spacer);
        }

        row.appendChild(createDomNodeLabel(node, isExpanded, hasChildren));

        if (node.nodeType === 1) {
          row.addEventListener('mouseenter', () => {
            if (state.attachedTabId !== null) {
              cdp('Overlay.highlightNode', {
                nodeId: node.nodeId,
                highlightConfig: NODE_HIGHLIGHT_CONFIG,
              }).catch(() => {});
            }
          });

          row.addEventListener('click', () => {
            selectDomNode(node.nodeId);
          });
        }

        dom.domTree.appendChild(row);

        if (hasChildren && isExpanded && Array.isArray(node.children)) {
          renderChildren(node.children, depth + 1);
        }
      }
    };

    renderChildren(root.children, 0);
  }

  async function selectDomNode(nodeId) {
    state.selectedNodeId = nodeId;
    expandPathToNode(nodeId);
    dom.elementsTreeSection.classList.remove('full-height');
    renderDomTree();
    await loadElementDetails(nodeId);
  }

  async function onNodeInspected(backendNodeId) {
    state.inspectMode = false;
    updateConnectionUI();

    try {
      try {
        await cdp('Overlay.setInspectMode', { mode: 'none', highlightConfig: {} });
      } catch {
        // Ignore if overlay already exited inspect mode.
      }
      if (state.domRootId === null) {
        await loadDomTree();
      }
      const pushed = await cdp('DOM.pushNodesByBackendIdsToFrontend', {
        backendNodeIds: [backendNodeId],
      });
      const nodeId = pushed?.nodeIds?.[0];
      if (!nodeId) return;

      switchMainTab('elements');
      await selectDomNode(nodeId);
      const selectedRow = dom.domTree.querySelector('.dom-node-row.selected');
      if (selectedRow) {
        selectedRow.scrollIntoView({ block: 'nearest' });
      }
    } catch (err) {
      showError(`Inspect failed: ${err.message}`);
    }
  }

  function formatNodeLabel(node) {
    const tag = (node.localName || node.nodeName || 'node').toLowerCase();
    const attrs = node.attributes || [];
    let id = '';
    let classes = '';
    for (let i = 0; i < attrs.length; i += 2) {
      if (attrs[i] === 'id' && attrs[i + 1]) id = `#${attrs[i + 1]}`;
      if (attrs[i] === 'class' && attrs[i + 1]) {
        classes = attrs[i + 1]
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 3)
          .map((c) => `.${c}`)
          .join('');
      }
    }
    return `${tag}${id}${classes}`;
  }

  async function loadElementDetails(nodeId) {
    if (!nodeId || state.attachedTabId === null) return;

    const [{ node }, computedRes, matchedRes] = await Promise.all([
      cdp('DOM.describeNode', { nodeId, depth: 0 }),
      cdp('CSS.getComputedStyleForNode', { nodeId }),
      cdp('CSS.getMatchedStylesForNode', { nodeId }),
    ]);

    // Dimensions from BoxModel (if rendered)
    let boxWidth = 0;
    let boxHeight = 0;
    try {
      const { model } = await cdp('DOM.getBoxModel', { nodeId });
      if (model) {
        boxWidth = Math.round(model.width);
        boxHeight = Math.round(model.height);
      }
    } catch {
      // Non-rendered nodes (e.g. display: none) throw on getBoxModel.
    }

    // Build ancestor breadcrumb via Runtime.callFunctionOn
    let crumbs = [formatNodeLabel(node)];
    try {
      const resolved = await cdp('DOM.resolveNode', { nodeId });
      if (resolved?.object?.objectId) {
        const crumbEval = await cdp('Runtime.callFunctionOn', {
          objectId: resolved.object.objectId,
          functionDeclaration: `function() {
            const chain = [];
            let el = this;
            while (el && el.nodeType === 1 && chain.length < 6) {
              let label = el.tagName.toLowerCase();
              if (el.id) label += '#' + el.id;
              else if (el.classList && el.classList.length) label += '.' + Array.from(el.classList).slice(0, 2).join('.');
              chain.unshift(label);
              el = el.parentElement;
            }
            return chain;
          }`,
          returnByValue: true,
        });
        if (Array.isArray(crumbEval?.result?.value) && crumbEval.result.value.length > 0) {
          crumbs = crumbEval.result.value;
        }
      }
    } catch {
      // Fallback to single-node label.
    }

    dom.elementsEmpty.classList.add('hidden');
    dom.elementsTreeSection.classList.remove('hidden');
    dom.elementsTreeSection.classList.remove('full-height');
    dom.elementsContent.classList.remove('hidden');

    renderBreadcrumb(crumbs);
    dom.elementSelector.textContent = formatNodeLabel(node);
    dom.elementSize.textContent = `${boxWidth} \u00d7 ${boxHeight}`;

    // Computed styles & Box model
    state.computedStyles = computedRes?.computedStyle || [];
    const styleMap = new Map(state.computedStyles.map((s) => [s.name, s.value]));
    updateBoxModel(styleMap, boxWidth, boxHeight);
    renderComputedStyles();

    // Inline styles
    const inlineStyle = matchedRes?.inlineStyle || {};
    state.inlineStyleSheetId = inlineStyle.styleSheetId || null;
    state.inlineStyleRange = inlineStyle.range || null;
    state.inlineProperties = (inlineStyle.cssProperties || [])
      .filter((p) => p.text !== undefined)
      .map((p) => ({ name: p.name, value: p.value }));

    renderInlineStyles();

    // Matched CSS Rules (most specific / last in cascade first, excluding user-agent defaults)
    state.matchedRules = (matchedRes?.matchedCSSRules || [])
      .filter((entry) => entry.rule?.origin !== 'user-agent')
      .reverse()
      .map((entry) => {
        const rule = entry.rule;
        const style = rule.style || {};
        return {
          selector: rule.selectorList?.text || '',
          source: state.styleSheetSources.get(rule.styleSheetId) || (rule.origin === 'inspector' ? 'inspector' : 'stylesheet'),
          styleSheetId: style.styleSheetId || null,
          range: style.range || null,
          properties: (style.cssProperties || [])
            .filter((p) => p.text !== undefined)
            .map((p) => ({ name: p.name, value: p.value })),
        };
      });

    renderMatchedRules();
  }

  function renderMatchedRules() {
    dom.matchedRulesList.innerHTML = '';

    if (state.matchedRules.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'matched-empty';
      empty.textContent = 'No author stylesheet rules matched.';
      dom.matchedRulesList.appendChild(empty);
      return;
    }

    for (const rule of state.matchedRules) {
      const block = document.createElement('div');
      block.className = 'css-rule-block';

      const header = document.createElement('div');
      header.className = 'css-rule-header';

      const selectorEl = document.createElement('span');
      selectorEl.className = 'css-rule-selector';
      selectorEl.textContent = `${rule.selector} {`;

      const sourceEl = document.createElement('span');
      sourceEl.className = 'css-rule-source';
      sourceEl.textContent = rule.source;

      header.append(selectorEl, sourceEl);

      const propsEl = document.createElement('div');
      propsEl.className = 'css-rule-props';

      const editable = Boolean(rule.styleSheetId && rule.range);

      rule.properties.forEach((prop, idx) => {
        const row = document.createElement('div');
        row.className = 'style-row';

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'style-input style-prop';
        nameInput.value = prop.name;
        nameInput.readOnly = !editable;
        nameInput.spellcheck = false;

        const colon = document.createElement('span');
        colon.textContent = ':';
        colon.style.color = 'var(--text-secondary)';

        const valInput = document.createElement('input');
        valInput.type = 'text';
        valInput.className = 'style-input style-val';
        valInput.value = prop.value;
        valInput.readOnly = !editable;
        valInput.spellcheck = false;

        if (editable) {
          const commit = () => {
            rule.properties[idx] = {
              name: nameInput.value.trim(),
              value: valInput.value.trim(),
            };
            applyRuleStylesToPage(rule);
          };
          nameInput.addEventListener('change', commit);
          valInput.addEventListener('change', commit);
          [nameInput, valInput].forEach((inp) => {
            inp.addEventListener('keydown', (e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
                inp.blur();
              }
            });
          });
        }

        row.append(nameInput, colon, valInput);
        propsEl.appendChild(row);
      });

      const closeBrace = document.createElement('div');
      closeBrace.className = 'style-brace';
      closeBrace.textContent = '}';

      block.append(header, propsEl, closeBrace);
      dom.matchedRulesList.appendChild(block);
    }
  }

  async function applyRuleStylesToPage(rule) {
    if (!rule.styleSheetId || !rule.range || state.attachedTabId === null) return;
    const cssText = rule.properties
      .filter((p) => p.name && p.value)
      .map((p) => `${p.name}: ${p.value};`)
      .join(' ');

    try {
      const res = await cdp('CSS.setStyleTexts', {
        edits: [
          {
            styleSheetId: rule.styleSheetId,
            range: rule.range,
            text: cssText,
          },
        ],
      });
      const updated = res?.styles?.[0];
      if (updated?.range) {
        rule.range = updated.range;
      }
      await refreshComputedAndBoxModel();
    } catch (err) {
      showError(`Failed to update rule: ${err.message}`);
    }
  }

  async function refreshComputedAndBoxModel() {
    if (!state.selectedNodeId || state.attachedTabId === null) return;
    const computedRes = await cdp('CSS.getComputedStyleForNode', {
      nodeId: state.selectedNodeId,
    });
    state.computedStyles = computedRes?.computedStyle || [];
    let boxWidth = 0;
    let boxHeight = 0;
    try {
      const { model } = await cdp('DOM.getBoxModel', { nodeId: state.selectedNodeId });
      if (model) {
        boxWidth = Math.round(model.width);
        boxHeight = Math.round(model.height);
      }
    } catch {
      // Ignore if hidden.
    }
    dom.elementSize.textContent = `${boxWidth} \u00d7 ${boxHeight}`;
    updateBoxModel(new Map(state.computedStyles.map((s) => [s.name, s.value])), boxWidth, boxHeight);
    renderComputedStyles();
  }

  function renderBreadcrumb(crumbs) {
    dom.elementBreadcrumb.innerHTML = '';
    crumbs.forEach((label, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.className = 'crumb-sep';
        sep.textContent = '>';
        dom.elementBreadcrumb.appendChild(sep);
      }
      const btn = document.createElement('span');
      btn.className = `crumb-btn${idx === crumbs.length - 1 ? ' active' : ''}`;
      btn.textContent = label;
      dom.elementBreadcrumb.appendChild(btn);
    });
  }

  function pxVal(styleMap, prop) {
    const raw = styleMap.get(prop) || '0px';
    const num = parseFloat(raw);
    if (Number.isNaN(num) || num === 0) return '0';
    return Number.isInteger(num) ? String(num) : num.toFixed(1);
  }

  function updateBoxModel(styleMap, width, height) {
    dom.bmMarginTop.textContent = pxVal(styleMap, 'margin-top');
    dom.bmMarginRight.textContent = pxVal(styleMap, 'margin-right');
    dom.bmMarginBottom.textContent = pxVal(styleMap, 'margin-bottom');
    dom.bmMarginLeft.textContent = pxVal(styleMap, 'margin-left');

    dom.bmBorderTop.textContent = pxVal(styleMap, 'border-top-width');
    dom.bmBorderRight.textContent = pxVal(styleMap, 'border-right-width');
    dom.bmBorderBottom.textContent = pxVal(styleMap, 'border-bottom-width');
    dom.bmBorderLeft.textContent = pxVal(styleMap, 'border-left-width');

    dom.bmPaddingTop.textContent = pxVal(styleMap, 'padding-top');
    dom.bmPaddingRight.textContent = pxVal(styleMap, 'padding-right');
    dom.bmPaddingBottom.textContent = pxVal(styleMap, 'padding-bottom');
    dom.bmPaddingLeft.textContent = pxVal(styleMap, 'padding-left');

    dom.bmContent.textContent = `${width} \u00d7 ${height}`;
  }

  function renderInlineStyles() {
    dom.inlineStylesList.innerHTML = '';
    state.inlineProperties.forEach((prop, index) => {
      const row = document.createElement('div');
      row.className = 'style-row';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'style-input style-prop';
      nameInput.value = prop.name;
      nameInput.placeholder = 'property';
      nameInput.spellcheck = false;

      const colon = document.createElement('span');
      colon.textContent = ':';
      colon.style.color = 'var(--text-secondary)';

      const valInput = document.createElement('input');
      valInput.type = 'text';
      valInput.className = 'style-input style-val';
      valInput.value = prop.value;
      valInput.placeholder = 'value';
      valInput.spellcheck = false;

      const removeBtn = document.createElement('button');
      removeBtn.className = 'style-remove-btn';
      removeBtn.title = 'Remove property';
      removeBtn.textContent = '\u00d7';

      const commitEdit = () => {
        state.inlineProperties[index] = {
          name: nameInput.value.trim(),
          value: valInput.value.trim(),
        };
        applyInlineStylesToPage();
      };

      nameInput.addEventListener('change', commitEdit);
      valInput.addEventListener('change', commitEdit);
      [nameInput, valInput].forEach((input) => {
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitEdit();
            input.blur();
          }
        });
      });

      removeBtn.addEventListener('click', () => {
        state.inlineProperties.splice(index, 1);
        renderInlineStyles();
        applyInlineStylesToPage();
      });

      row.append(nameInput, colon, valInput, removeBtn);
      dom.inlineStylesList.appendChild(row);
    });
  }

  function addInlineStyleRow() {
    state.inlineProperties.push({ name: '', value: '' });
    renderInlineStyles();
    const inputs = dom.inlineStylesList.querySelectorAll('.style-prop');
    const last = inputs[inputs.length - 1];
    if (last) last.focus();
  }

  async function applyInlineStylesToPage() {
    if (!state.selectedNodeId || state.attachedTabId === null) return;

    const cssText = state.inlineProperties
      .filter((p) => p.name && p.value)
      .map((p) => `${p.name}: ${p.value};`)
      .join(' ');

    try {
      if (state.inlineStyleSheetId && state.inlineStyleRange) {
        const res = await cdp('CSS.setStyleTexts', {
          edits: [
            {
              styleSheetId: state.inlineStyleSheetId,
              range: state.inlineStyleRange,
              text: cssText,
            },
          ],
        });
        const updated = res?.styles?.[0];
        if (updated?.range) {
          state.inlineStyleRange = updated.range;
        }
      } else {
        await cdp('DOM.setAttributeValue', {
          nodeId: state.selectedNodeId,
          name: 'style',
          value: cssText,
        });
      }
      // Refresh computed styles and box model to reflect the live change.
      const computedRes = await cdp('CSS.getComputedStyleForNode', {
        nodeId: state.selectedNodeId,
      });
      state.computedStyles = computedRes?.computedStyle || [];
      let boxWidth = 0;
      let boxHeight = 0;
      try {
        const { model } = await cdp('DOM.getBoxModel', { nodeId: state.selectedNodeId });
        if (model) {
          boxWidth = Math.round(model.width);
          boxHeight = Math.round(model.height);
        }
      } catch {
        // Ignore if hidden.
      }
      dom.elementSize.textContent = `${boxWidth} \u00d7 ${boxHeight}`;
      updateBoxModel(new Map(state.computedStyles.map((s) => [s.name, s.value])), boxWidth, boxHeight);
      renderComputedStyles();
    } catch (err) {
      showError(`Failed to update style: ${err.message}`);
    }
  }

  function renderComputedStyles() {
    const query = dom.inputComputedFilter.value.trim().toLowerCase();
    dom.computedStylesList.innerHTML = '';

    const filtered = state.computedStyles.filter((item) => {
      if (!query) return KEY_COMPUTED_PROPS.has(item.name);
      return item.name.toLowerCase().includes(query) || item.value.toLowerCase().includes(query);
    });

    for (const item of filtered) {
      const row = document.createElement('div');
      row.className = 'computed-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'computed-name';
      nameEl.textContent = item.name;

      const valEl = document.createElement('span');
      valEl.className = 'computed-val';
      valEl.textContent = item.value;

      row.append(nameEl, valEl);
      dom.computedStylesList.appendChild(row);
    }
  }

  // ---------------------------------------------------------------------------
  // Tab 2: Interactive Console & JS REPL
  // ---------------------------------------------------------------------------
  function formatTimestamp(ms = Date.now()) {
    const d = new Date(ms);
    return d.toTimeString().slice(0, 8);
  }

  function formatRemoteObjectText(obj) {
    if (!obj) return 'undefined';
    if (obj.type === 'undefined') return 'undefined';
    if (obj.value !== undefined) {
      return typeof obj.value === 'string' ? obj.value : JSON.stringify(obj.value, null, 2);
    }
    if (obj.preview?.properties) {
      const props = obj.preview.properties
        .map((p) => `${p.name}: ${p.value ?? p.type}`)
        .join(', ');
      return `${obj.className || obj.type} { ${props}${obj.preview.overflow ? ', ...' : ''} }`;
    }
    return obj.description || obj.unserializableValue || `[${obj.type}]`;
  }

  function createRemoteObjectElement(obj) {
    if (obj && obj.objectId && obj.value === undefined) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.style.cursor = 'pointer';
      summary.textContent = formatRemoteObjectText(obj);

      const propContainer = document.createElement('div');
      propContainer.style.paddingLeft = '12px';
      propContainer.style.color = 'var(--text-secondary)';
      propContainer.textContent = 'Loading...';

      let loaded = false;
      details.addEventListener('toggle', async () => {
        if (!details.open || loaded) return;
        loaded = true;
        try {
          const res = await cdp('Runtime.getProperties', {
            objectId: obj.objectId,
            ownProperties: true,
          });
          const entries = (res?.result || [])
            .filter((p) => p.enumerable)
            .map((p) => `${p.name}: ${formatRemoteObjectText(p.value)}`);
          propContainer.textContent = entries.length ? entries.join('\n') : '(no enumerable properties)';
        } catch (err) {
          propContainer.textContent = `Error: ${err.message}`;
        }
      });

      details.append(summary, propContainer);
      return details;
    }

    const span = document.createElement('span');
    span.textContent = formatRemoteObjectText(obj);
    return span;
  }

  function appendConsoleEntry({ level, text, args = [], time = formatTimestamp() }) {
    const entry = { level, text, args, time };
    state.consoleEntries.push(entry);

    if (level === 'error') {
      state.consoleErrorCount += 1;
      updateConsoleBadge();
    }

    if (matchesConsoleFilter(entry)) {
      renderSingleConsoleEntry(entry);
      dom.consoleOutput.scrollTop = dom.consoleOutput.scrollHeight;
    }
  }

  function updateConsoleBadge() {
    if (state.consoleErrorCount > 0) {
      dom.badgeConsoleErrors.textContent = String(state.consoleErrorCount);
      dom.badgeConsoleErrors.classList.remove('hidden');
      dom.badgeConsoleErrors.classList.add('has-errors');
    } else {
      dom.badgeConsoleErrors.classList.add('hidden');
    }
  }

  function matchesConsoleFilter(entry) {
    const levelMatch =
      state.consoleFilterLevel === 'all' ||
      entry.level === state.consoleFilterLevel ||
      (state.consoleFilterLevel === 'log' && (entry.level === 'info' || entry.level === 'eval' || entry.level === 'result'));

    if (!levelMatch) return false;
    if (!state.consoleFilterText) return true;

    const hay = [
      entry.text || '',
      ...entry.args.map((a) => formatRemoteObjectText(a)),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(state.consoleFilterText.toLowerCase());
  }

  function renderSingleConsoleEntry(entry) {
    const row = document.createElement('div');
    row.className = `console-entry level-${entry.level}`;

    const timeEl = document.createElement('span');
    timeEl.className = 'console-time';
    timeEl.textContent = entry.time;

    const badge = document.createElement('span');
    badge.className = `console-badge badge-${entry.level}`;
    badge.textContent = entry.level;

    const body = document.createElement('div');
    body.className = 'console-body';

    if (entry.args && entry.args.length > 0) {
      entry.args.forEach((arg, idx) => {
        if (idx > 0) body.appendChild(document.createTextNode(' '));
        body.appendChild(createRemoteObjectElement(arg));
      });
    } else {
      body.textContent = entry.text || '';
    }

    row.append(timeEl, badge, body);
    dom.consoleOutput.appendChild(row);
  }

  function renderAllConsoleEntries() {
    dom.consoleOutput.innerHTML = '';
    for (const entry of state.consoleEntries) {
      if (matchesConsoleFilter(entry)) {
        renderSingleConsoleEntry(entry);
      }
    }
    dom.consoleOutput.scrollTop = dom.consoleOutput.scrollHeight;
  }

  function clearConsole() {
    state.consoleEntries = [];
    state.consoleErrorCount = 0;
    updateConsoleBadge();
    dom.consoleOutput.innerHTML = '';
  }

  function onConsoleApiCalled(params) {
    const type = params.type || 'log';
    const level =
      type === 'warning' ? 'warn' : type === 'error' || type === 'assert' ? 'error' : type === 'info' ? 'info' : 'log';
    appendConsoleEntry({
      level,
      args: params.args || [],
      time: formatTimestamp(params.timestamp),
    });
  }

  function onRuntimeException(params) {
    const details = params.exceptionDetails || {};
    const msg =
      details.exception?.description ||
      details.text ||
      'Uncaught exception';
    appendConsoleEntry({
      level: 'error',
      text: msg,
      time: formatTimestamp(params.timestamp),
    });
  }

  function onLogEntryAdded(params) {
    const e = params.entry || {};
    const level = e.level === 'warning' ? 'warn' : e.level === 'error' ? 'error' : 'info';
    appendConsoleEntry({
      level,
      text: `[${e.source || 'browser'}] ${e.text || ''}`,
      time: formatTimestamp(e.timestamp),
    });
  }

  async function executeRepl(expression) {
    const code = expression.trim();
    if (!code) return;

    state.replHistory.push(code);
    state.replHistoryIndex = state.replHistory.length;

    appendConsoleEntry({ level: 'eval', text: `> ${code}` });

    if (!(await ensureAttached())) return;

    try {
      const res = await cdp('Runtime.evaluate', {
        expression: code,
        awaitPromise: true,
        returnByValue: true,
        generatePreview: true,
      });

      if (res.exceptionDetails) {
        onRuntimeException({ exceptionDetails: res.exceptionDetails });
      } else {
        appendConsoleEntry({
          level: 'result',
          args: [res.result],
        });
      }
    } catch (err) {
      appendConsoleEntry({ level: 'error', text: err.message });
    }
  }

  // ---------------------------------------------------------------------------
  // Tab 3: Network Monitor
  // ---------------------------------------------------------------------------
  function mapResourceCategory(type = '') {
    const t = type.toLowerCase();
    if (t === 'xhr' || t === 'fetch') return 'Fetch/XHR';
    if (t === 'script') return 'Script';
    if (t === 'stylesheet') return 'Stylesheet';
    if (t === 'image') return 'Img';
    if (t === 'document') return 'Doc';
    return type || 'Other';
  }

  function extractUrlName(url = '') {
    try {
      const u = new URL(url);
      const segments = u.pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1] || '/';
      return `${last}${u.search}`;
    } catch {
      return url;
    }
  }

  function onNetworkRequestWillBeSent(params) {
    const { requestId, request, timestamp, type } = params;
    const existing = state.networkRequests.get(requestId);
    const record = existing || {
      requestId,
      url: request.url,
      method: request.method || 'GET',
      requestHeaders: request.headers || {},
      postData: request.postData || null,
      type: mapResourceCategory(type),
      rawType: type || 'Other',
      startTime: timestamp,
      status: null,
      statusText: '',
      responseHeaders: {},
      durationMs: null,
      failed: false,
      errorText: '',
      done: false,
    };

    if (!existing) {
      state.networkRequests.set(requestId, record);
      state.networkOrder.push(requestId);
    }

    updateNetworkBadge();
    renderNetworkTable();
  }

  function onNetworkResponseReceived(params) {
    const rec = state.networkRequests.get(params.requestId);
    if (!rec) return;

    const { response, type } = params;
    rec.status = response.status;
    rec.statusText = response.statusText || '';
    rec.responseHeaders = response.headers || {};
    if (type) {
      rec.type = mapResourceCategory(type);
      rec.rawType = type;
    }

    renderNetworkTable();
    if (state.selectedRequestId === params.requestId) {
      renderNetworkDrawer();
    }
  }

  function onNetworkLoadingFinished(params) {
    const rec = state.networkRequests.get(params.requestId);
    if (!rec) return;
    rec.done = true;
    rec.durationMs = Math.max(0, Math.round((params.timestamp - rec.startTime) * 1000));
    renderNetworkTable();
  }

  function onNetworkLoadingFailed(params) {
    const rec = state.networkRequests.get(params.requestId);
    if (!rec) return;
    rec.done = true;
    rec.failed = true;
    rec.errorText = params.errorText || 'Failed';
    rec.durationMs = Math.max(0, Math.round((params.timestamp - rec.startTime) * 1000));
    renderNetworkTable();
  }

  function updateNetworkBadge() {
    const count = state.networkOrder.length;
    if (count > 0) {
      dom.badgeNetworkCount.textContent = String(count);
      dom.badgeNetworkCount.classList.remove('hidden');
    } else {
      dom.badgeNetworkCount.classList.add('hidden');
    }
  }

  function matchesNetworkFilter(rec) {
    switch (state.networkFilter) {
      case 'xhr':
        return rec.type === 'Fetch/XHR';
      case 'js':
        return rec.type === 'Script';
      case 'css':
        return rec.type === 'Stylesheet';
      case 'error':
        return rec.failed || (rec.status !== null && rec.status >= 400);
      default:
        return true;
    }
  }

  function getStatusClass(rec) {
    if (rec.failed) return 'net-status-fail';
    if (rec.status == null) return 'net-status-pending';
    if (rec.status >= 400) return 'net-status-4xx';
    if (rec.status >= 300) return 'net-status-3xx';
    return 'net-status-2xx';
  }

  function renderNetworkTable() {
    dom.networkTbody.innerHTML = '';
    for (const reqId of state.networkOrder) {
      const rec = state.networkRequests.get(reqId);
      if (!rec || !matchesNetworkFilter(rec)) continue;

      const tr = document.createElement('tr');
      if (state.selectedRequestId === reqId) tr.classList.add('selected');

      const tdStatus = document.createElement('td');
      tdStatus.className = `col-status ${getStatusClass(rec)}`;
      tdStatus.textContent = rec.failed ? 'Failed' : rec.status != null ? String(rec.status) : '...';

      const tdMethod = document.createElement('td');
      tdMethod.className = 'col-method';
      tdMethod.textContent = rec.method;

      const tdName = document.createElement('td');
      tdName.className = 'col-name';
      tdName.title = rec.url;
      tdName.textContent = extractUrlName(rec.url);

      const tdType = document.createElement('td');
      tdType.className = 'col-type';
      tdType.textContent = rec.type;

      const tdTime = document.createElement('td');
      tdTime.className = 'col-time';
      tdTime.textContent = rec.durationMs != null ? `${rec.durationMs}ms` : '...';

      tr.append(tdStatus, tdMethod, tdName, tdType, tdTime);
      tr.addEventListener('click', () => {
        state.selectedRequestId = reqId;
        dom.networkDrawer.classList.remove('hidden');
        renderNetworkTable();
        renderNetworkDrawer();
      });

      dom.networkTbody.appendChild(tr);
    }
  }

  async function renderNetworkDrawer() {
    const rec = state.networkRequests.get(state.selectedRequestId);
    if (!rec) return;

    dom.networkDrawerBody.innerHTML = '';

    if (state.drawerTab === 'headers') {
      const addSection = (title, entries) => {
        const h = document.createElement('div');
        h.className = 'drawer-section-title';
        h.textContent = title;
        dom.networkDrawerBody.appendChild(h);

        for (const [k, v] of entries) {
          const row = document.createElement('div');
          row.className = 'kv-row';
          const keyEl = document.createElement('span');
          keyEl.className = 'kv-key';
          keyEl.textContent = `${k}:`;
          const valEl = document.createElement('span');
          valEl.className = 'kv-val';
          valEl.textContent = String(v);
          row.append(keyEl, valEl);
          dom.networkDrawerBody.appendChild(row);
        }
      };

      addSection('General', [
        ['Request URL', rec.url],
        ['Request Method', rec.method],
        ['Status Code', rec.failed ? `Failed (${rec.errorText})` : `${rec.status ?? 'Pending'} ${rec.statusText}`],
      ]);

      const respHeaders = Object.entries(rec.responseHeaders || {});
      if (respHeaders.length) addSection('Response Headers', respHeaders);

      const reqHeaders = Object.entries(rec.requestHeaders || {});
      if (reqHeaders.length) addSection('Request Headers', reqHeaders);

      if (rec.postData) {
        const h = document.createElement('div');
        h.className = 'drawer-section-title';
        h.textContent = 'Request Payload';
        const pre = document.createElement('pre');
        pre.className = 'response-pre';
        pre.textContent = rec.postData;
        dom.networkDrawerBody.append(h, pre);
      }
      return;
    }

    // Response Body Tab
    const pre = document.createElement('pre');
    pre.className = 'response-pre';
    pre.textContent = 'Loading response body...';
    dom.networkDrawerBody.appendChild(pre);

    try {
      const res = await cdp('Network.getResponseBody', { requestId: rec.requestId });
      if (res.base64Encoded) {
        pre.textContent = `[Base64 encoded payload (${res.body.length} chars)]`;
      } else {
        try {
          const parsed = JSON.parse(res.body);
          pre.textContent = JSON.stringify(parsed, null, 2);
        } catch {
          pre.textContent = res.body || '(Empty response)';
        }
      }
    } catch (err) {
      pre.textContent = `Response body unavailable: ${err.message}`;
    }
  }

  function clearNetwork() {
    state.networkRequests.clear();
    state.networkOrder = [];
    state.selectedRequestId = null;
    dom.networkDrawer.classList.add('hidden');
    updateNetworkBadge();
    renderNetworkTable();
  }

  // ---------------------------------------------------------------------------
  // Tab Switching & Event Bindings
  // ---------------------------------------------------------------------------
  function switchMainTab(tabName) {
    state.activeMainTab = tabName;
    dom.tabButtons.forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    dom.tabPanels.forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${tabName}`);
    });
  }

  function bindEvents() {
    // Top bar
    dom.btnAttach.addEventListener('click', () => {
      if (state.attachedTabId !== null) {
        detachDebugger();
      } else {
        attachToTab();
      }
    });

    dom.btnSwitchTab.addEventListener('click', switchToActiveTab);
    dom.btnDismissError.addEventListener('click', hideError);

    dom.chkAutoReattach.addEventListener('change', (e) => {
      state.autoReattach = e.target.checked;
    });

    dom.btnInspect.addEventListener('click', () => toggleInspectMode());
    dom.btnEmptyInspect.addEventListener('click', () => toggleInspectMode(true));

    // Device Toolbar
    dom.btnDeviceToggle.addEventListener('click', () => {
      if (state.currentPreset === 'responsive') {
        applyDevicePreset(state.lastDevicePreset, state.isRotated);
      } else {
        applyDevicePreset('responsive', false);
      }
    });

    dom.selectPreset.addEventListener('change', (e) => {
      applyDevicePreset(e.target.value, false);
    });

    dom.btnRotate.addEventListener('click', rotateOrientation);
    dom.btnResetViewport.addEventListener('click', resetViewport);

    // Main Tabs
    dom.tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => switchMainTab(btn.dataset.tab));
    });

    // Elements Inspector
    dom.btnRefreshDom.addEventListener('click', loadDomTree);
    dom.domTree.addEventListener('mouseleave', () => {
      if (state.attachedTabId !== null) {
        cdp('Overlay.hideHighlight').catch(() => {});
      }
    });
    dom.btnRefreshElement.addEventListener('click', () => {
      if (state.selectedNodeId) loadElementDetails(state.selectedNodeId);
    });
    dom.btnAddStyle.addEventListener('click', addInlineStyleRow);
    dom.inputComputedFilter.addEventListener('input', renderComputedStyles);

    // Console
    dom.inputConsoleFilter.addEventListener('input', (e) => {
      state.consoleFilterText = e.target.value;
      renderAllConsoleEntries();
    });

    dom.consoleLevelPills.addEventListener('click', (e) => {
      const pill = e.target.closest('.pill');
      if (!pill) return;
      state.consoleFilterLevel = pill.dataset.level;
      dom.consoleLevelPills.querySelectorAll('.pill').forEach((p) => p.classList.toggle('active', p === pill));
      renderAllConsoleEntries();
    });

    dom.btnClearConsole.addEventListener('click', clearConsole);

    dom.inputRepl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const val = dom.inputRepl.value;
        dom.inputRepl.value = '';
        executeRepl(val);
      } else if (e.key === 'ArrowUp') {
        if (state.replHistory.length === 0) return;
        e.preventDefault();
        state.replHistoryIndex = Math.max(0, state.replHistoryIndex - 1);
        dom.inputRepl.value = state.replHistory[state.replHistoryIndex] || '';
      } else if (e.key === 'ArrowDown') {
        if (state.replHistory.length === 0) return;
        e.preventDefault();
        state.replHistoryIndex = Math.min(state.replHistory.length, state.replHistoryIndex + 1);
        dom.inputRepl.value = state.replHistory[state.replHistoryIndex] || '';
      }
    });

    // Network
    dom.networkFilterPills.addEventListener('click', (e) => {
      const pill = e.target.closest('.pill');
      if (!pill) return;
      state.networkFilter = pill.dataset.filter;
      dom.networkFilterPills.querySelectorAll('.pill').forEach((p) => p.classList.toggle('active', p === pill));
      renderNetworkTable();
    });

    dom.btnClearNetwork.addEventListener('click', clearNetwork);
    dom.btnCloseDrawer.addEventListener('click', () => {
      state.selectedRequestId = null;
      dom.networkDrawer.classList.add('hidden');
      renderNetworkTable();
    });

    dom.drawerTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        state.drawerTab = tab.dataset.drawerTab;
        dom.drawerTabs.forEach((t) => t.classList.toggle('active', t === tab));
        renderNetworkDrawer();
      });
    });

    // Global Keyboard Shortcuts inside Side Panel
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (state.activeMainTab === 'console') clearConsole();
        else if (state.activeMainTab === 'network') clearNetwork();
      } else if (e.key === 'Escape') {
        if (state.inspectMode) {
          toggleInspectMode(false);
        } else if (!dom.networkDrawer.classList.contains('hidden')) {
          state.selectedRequestId = null;
          dom.networkDrawer.classList.add('hidden');
          renderNetworkTable();
        }
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Initialize
  // ---------------------------------------------------------------------------
  connectPort();
  bindEvents();
  syncInitialState();
})();
