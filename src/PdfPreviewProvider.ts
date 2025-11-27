import * as vscode from 'vscode';
import * as fs from 'fs';
import { MetadataItem, Entity, TextOccurrence } from './types';

export class PdfPreviewProvider implements vscode.CustomReadonlyEditorProvider {
  public static readonly viewType = 'pdf-map.pdfPreview';

  private static activeWebview: vscode.WebviewPanel | undefined;
  private static currentPage: number = 1;
  private static currentDocumentUri: vscode.Uri | undefined;

  private onDocumentOpenedEmitter = new vscode.EventEmitter<vscode.Uri>();
  public readonly onDocumentOpened = this.onDocumentOpenedEmitter.event;

  constructor(private readonly context: vscode.ExtensionContext) {}

  public static getCurrentDocumentUri(): vscode.Uri | undefined {
    return PdfPreviewProvider.currentDocumentUri;
  }

  public static getActiveWebview(): vscode.WebviewPanel | undefined {
    return PdfPreviewProvider.activeWebview;
  }

  public async openCustomDocument(
    uri: vscode.Uri,
    _openContext: vscode.CustomDocumentOpenContext,
    _token: vscode.CancellationToken
  ): Promise<vscode.CustomDocument> {
    return { uri, dispose: () => {} };
  }

  public async resolveCustomEditor(
    document: vscode.CustomDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): Promise<void> {
    PdfPreviewProvider.activeWebview = webviewPanel;
    PdfPreviewProvider.currentDocumentUri = document.uri;

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.file(document.uri.fsPath).with({ path: require('path').dirname(document.uri.fsPath) })]
    };

    webviewPanel.webview.html = this.getHtmlForPdf(webviewPanel.webview, document.uri);

    this.onDocumentOpenedEmitter.fire(document.uri);

    webviewPanel.onDidDispose(() => {
      if (PdfPreviewProvider.activeWebview === webviewPanel) {
        PdfPreviewProvider.activeWebview = undefined;
        PdfPreviewProvider.currentDocumentUri = undefined;
      }
    });

    webviewPanel.webview.onDidReceiveMessage(message => {
      switch (message.type) {
        case 'ready':
          console.log('PDF Webview ready');
          break;
        case 'pageChanged':
          PdfPreviewProvider.currentPage = message.page;
          break;
      }
    });
  }

  public static navigateToHeading(item: MetadataItem): void {
    const webview = PdfPreviewProvider.activeWebview;
    if (webview) {
      webview.webview.postMessage({
        type: 'navigateToPage',
        page: item.page
      });
    }
  }

  public static navigateToEntity(entity: Entity): void {
    const webview = PdfPreviewProvider.activeWebview;
    if (webview) {
      webview.webview.postMessage({
        type: 'highlightEntity',
        occurrences: entity.occurrences,
        firstPage: entity.firstPage
      });
    }
  }

  public static clearHighlights(): void {
    const webview = PdfPreviewProvider.activeWebview;
    if (webview) {
      webview.webview.postMessage({
        type: 'clearHighlights'
      });
    }
  }

  private getHtmlForPdf(webview: vscode.Webview, uri: vscode.Uri): string {
    const pdfData = fs.readFileSync(uri.fsPath);
    const base64Pdf = pdfData.toString('base64');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>PDF Preview</title>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    body {
      background-color: var(--vscode-editor-background, #1e1e1e);
      color: var(--vscode-foreground, #cccccc);
      font-family: var(--vscode-font-family);
      overflow: auto;
    }
    #toolbar {
      position: sticky;
      top: 0;
      background-color: var(--vscode-editorWidget-background, #252526);
      padding: 8px 16px;
      display: flex;
      align-items: center;
      gap: 16px;
      border-bottom: 1px solid var(--vscode-editorWidget-border, #454545);
      z-index: 100;
    }
    #toolbar button {
      background-color: var(--vscode-button-background, #0e639c);
      color: var(--vscode-button-foreground, #ffffff);
      border: none;
      padding: 6px 12px;
      cursor: pointer;
      border-radius: 3px;
    }
    #toolbar button:hover {
      background-color: var(--vscode-button-hoverBackground, #1177bb);
    }
    #toolbar button:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    #pageInfo {
      font-size: 14px;
    }
    #pdfContainer {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 20px;
      gap: 20px;
    }
    .page-wrapper {
      background: white;
      box-shadow: 0 2px 10px rgba(0,0,0,0.3);
      position: relative;
    }
    .page-wrapper.highlight {
      outline: 4px solid var(--vscode-focusBorder, #007acc);
    }
    canvas {
      display: block;
    }
    .page-number {
      position: absolute;
      bottom: -25px;
      left: 50%;
      transform: translateX(-50%);
      font-size: 12px;
      color: var(--vscode-descriptionForeground, #8c8c8c);
    }
    .highlight-overlay {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
    .entity-highlight {
      position: absolute;
      background-color: rgba(255, 244, 130, 0.25);
      border: none;
      border-radius: 2px;
      pointer-events: none;
      animation: pulse 1.5s ease-in-out 2;
    }
    @keyframes pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.5; }
    }
    
    /* Search overlay styles */
    .search-overlay {
      position: fixed;
      top: 60px;
      right: 20px;
      width: 350px;
      background: var(--vscode-editorWidget-background, #252526);
      border: 1px solid var(--vscode-editorWidget-border, #454545);
      border-radius: 6px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      z-index: 200;
    }
    .search-overlay.hidden {
      display: none;
    }
    .search-header {
      display: flex;
      align-items: center;
      padding: 10px 12px;
      gap: 8px;
      border-bottom: 1px solid var(--vscode-editorWidget-border, #454545);
    }
    .search-icon {
      font-size: 14px;
      opacity: 0.7;
    }
    .search-header input {
      flex: 1;
      background: var(--vscode-input-background, #3c3c3c);
      border: 1px solid var(--vscode-input-border, #3c3c3c);
      color: var(--vscode-input-foreground, #cccccc);
      padding: 6px 10px;
      border-radius: 4px;
      font-size: 13px;
      outline: none;
    }
    .search-header input:focus {
      border-color: var(--vscode-focusBorder, #007acc);
    }
    .search-header input::placeholder {
      color: var(--vscode-input-placeholderForeground, #8c8c8c);
    }
    .close-search {
      background: none;
      border: none;
      color: var(--vscode-foreground, #cccccc);
      font-size: 18px;
      cursor: pointer;
      padding: 4px 8px;
      opacity: 0.7;
    }
    .close-search:hover {
      opacity: 1;
    }
    .search-results {
      max-height: 300px;
      overflow-y: auto;
    }
    .search-result-item {
      padding: 10px 14px;
      cursor: pointer;
      border-bottom: 1px solid var(--vscode-editorWidget-border, #3c3c3c);
      font-size: 13px;
    }
    .search-result-item:last-child {
      border-bottom: none;
    }
    .search-result-item:hover {
      background: var(--vscode-list-hoverBackground, #2a2d2e);
    }
    .search-result-item.active {
      background: var(--vscode-list-activeSelectionBackground, #094771);
    }
    .search-result-text {
      color: var(--vscode-foreground, #cccccc);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .search-result-page {
      color: var(--vscode-descriptionForeground, #8c8c8c);
      font-size: 11px;
      margin-top: 4px;
    }
    .search-status {
      padding: 10px 14px;
      font-size: 12px;
      color: var(--vscode-descriptionForeground, #8c8c8c);
      border-top: 1px solid var(--vscode-editorWidget-border, #3c3c3c);
    }
    .no-results {
      padding: 20px 14px;
      text-align: center;
      color: var(--vscode-descriptionForeground, #8c8c8c);
      font-size: 13px;
    }
  </style>
</head>
<body>
  <div id="toolbar">
    <button id="prevPage">Previous</button>
    <span id="pageInfo">Page 1 / ?</span>
    <button id="nextPage">Next</button>
    <button id="zoomOut">-</button>
    <span id="zoomLevel">100%</span>
    <button id="zoomIn">+</button>
    <button id="searchBtn" title="Search (Cmd+F)">🔍</button>
    <button id="clearHighlights" style="margin-left: auto;">Clear Highlights</button>
  </div>
  
  <div id="searchOverlay" class="search-overlay hidden">
    <div class="search-header">
      <span class="search-icon">🔍</span>
      <input type="text" id="searchInput" placeholder="Search in document...">
      <button class="close-search" id="closeSearch">×</button>
    </div>
    <div id="searchResults" class="search-results"></div>
  </div>
  
  <div id="pdfContainer"></div>
  
  <script>
    const vscode = acquireVsCodeApi();
    
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    
    const pdfData = atob('${base64Pdf}');
    const pdfArray = new Uint8Array(pdfData.length);
    for (let i = 0; i < pdfData.length; i++) {
      pdfArray[i] = pdfData.charCodeAt(i);
    }
    
    let pdfDoc = null;
    let currentPage = 1;
    let scale = 1.0;
    let pageData = [];
    let pageTextContent = [];
    let searchResults = [];
    let activeResultIndex = -1;
    
    async function loadPdf() {
      pdfDoc = await pdfjsLib.getDocument({ data: pdfArray }).promise;
      document.getElementById('pageInfo').textContent = 'Page ' + currentPage + ' / ' + pdfDoc.numPages;
      await renderAllPages();
      await extractTextContent();
      vscode.postMessage({ type: 'ready' });
    }
    
    async function extractTextContent() {
      pageTextContent = [];
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const page = await pdfDoc.getPage(i);
        const viewport = page.getViewport({ scale: 1.0 });
        const textContent = await page.getTextContent();
        pageTextContent[i] = {
          items: textContent.items.map(item => ({
            str: item.str,
            transform: item.transform,
            width: item.width,
            height: Math.sqrt(item.transform[0] * item.transform[0] + item.transform[1] * item.transform[1])
          })),
          viewport
        };
      }
    }
    
    async function renderAllPages() {
      const container = document.getElementById('pdfContainer');
      container.innerHTML = '';
      pageData = [];
      
      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: scale });
        
        const wrapper = document.createElement('div');
        wrapper.className = 'page-wrapper';
        wrapper.id = 'page-' + pageNum;
        wrapper.style.width = viewport.width + 'px';
        wrapper.style.height = viewport.height + 'px';
        
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        
        wrapper.appendChild(canvas);
        
        // Add highlight overlay container
        const overlay = document.createElement('div');
        overlay.className = 'highlight-overlay';
        overlay.id = 'overlay-' + pageNum;
        wrapper.appendChild(overlay);
        
        const pageLabel = document.createElement('div');
        pageLabel.className = 'page-number';
        pageLabel.textContent = 'Page ' + pageNum;
        wrapper.appendChild(pageLabel);
        
        container.appendChild(wrapper);
        
        pageData.push({ 
          canvas, 
          wrapper, 
          overlay,
          pageNum,
          viewport
        });
        
        await page.render({
          canvasContext: context,
          viewport: viewport
        }).promise;
      }
    }
    
    function navigateToPage(pageNum) {
      if (pageNum < 1 || pageNum > pdfDoc.numPages) return;
      
      currentPage = pageNum;
      document.getElementById('pageInfo').textContent = 'Page ' + currentPage + ' / ' + pdfDoc.numPages;
      
      pageData.forEach(p => p.wrapper.classList.remove('highlight'));
      
      const wrapper = document.getElementById('page-' + pageNum);
      if (wrapper) {
        wrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
        wrapper.classList.add('highlight');
        setTimeout(() => wrapper.classList.remove('highlight'), 2000);
      }
      
      vscode.postMessage({ type: 'pageChanged', page: pageNum });
    }
    
    function clearAllHighlights() {
      pageData.forEach(p => {
        const overlay = p.overlay;
        if (overlay) {
          overlay.innerHTML = '';
        }
      });
    }
    
    function highlightEntity(occurrences, firstPage) {
      clearAllHighlights();
      
      occurrences.forEach(occ => {
        const pageInfo = pageData.find(p => p.pageNum === occ.page);
        if (!pageInfo) return;
        
        const overlay = pageInfo.overlay;
        const highlight = document.createElement('div');
        highlight.className = 'entity-highlight';
        
        // Scale bounding box to current scale with slight height padding
        const heightPadding = 2;
        highlight.style.left = (occ.boundingBox.x * scale) + 'px';
        highlight.style.top = ((occ.boundingBox.y - heightPadding) * scale) + 'px';
        highlight.style.width = (occ.boundingBox.width * scale) + 'px';
        highlight.style.height = ((occ.boundingBox.height + heightPadding * 2) * scale) + 'px';
        
        overlay.appendChild(highlight);
      });
      
      // Navigate to first page
      if (firstPage) {
        navigateToPage(firstPage);
      }
    }
    
    // Search functions
    function toggleSearch() {
      const overlay = document.getElementById('searchOverlay');
      overlay.classList.toggle('hidden');
      if (!overlay.classList.contains('hidden')) {
        document.getElementById('searchInput').focus();
        document.getElementById('searchInput').select();
      }
    }
    
    function closeSearch() {
      document.getElementById('searchOverlay').classList.add('hidden');
      clearAllHighlights();
      searchResults = [];
      activeResultIndex = -1;
    }
    
    function searchDocument(query) {
      if (!query || query.length < 2) {
        renderSearchResults([]);
        return;
      }
      
      const results = [];
      const queryLower = query.toLowerCase();
      
      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        const pageContent = pageTextContent[pageNum];
        if (!pageContent) continue;
        
        let lineText = '';
        let lineItems = [];
        let lastY = -1;
        
        for (const item of pageContent.items) {
          const y = pageContent.viewport.height - item.transform[5];
          
          if (lastY !== -1 && Math.abs(y - lastY) > 5) {
            checkLineForMatch(lineText, lineItems, queryLower, pageNum, pageContent.viewport, results);
            lineText = '';
            lineItems = [];
          }
          
          lineText += item.str;
          lineItems.push(item);
          lastY = y;
        }
        
        if (lineText) {
          checkLineForMatch(lineText, lineItems, queryLower, pageNum, pageContent.viewport, results);
        }
      }
      
      searchResults = results;
      renderSearchResults(results);
    }
    
    function checkLineForMatch(lineText, lineItems, queryLower, pageNum, viewport, results) {
      const lineLower = lineText.toLowerCase();
      let searchIndex = 0;
      
      while (true) {
        const matchIndex = lineLower.indexOf(queryLower, searchIndex);
        if (matchIndex === -1) break;
        
        const contextStart = Math.max(0, matchIndex - 20);
        const contextEnd = Math.min(lineText.length, matchIndex + queryLower.length + 20);
        let contextText = lineText.substring(contextStart, contextEnd);
        if (contextStart > 0) contextText = '...' + contextText;
        if (contextEnd < lineText.length) contextText = contextText + '...';
        
        // Calculate bounding box
        let charCount = 0;
        let startItem = lineItems[0];
        let endItem = lineItems[lineItems.length - 1];
        
        for (const item of lineItems) {
          if (charCount <= matchIndex && charCount + item.str.length > matchIndex) {
            startItem = item;
          }
          if (charCount < matchIndex + queryLower.length) {
            endItem = item;
          }
          charCount += item.str.length;
        }
        
        const x = startItem.transform[4];
        const y = viewport.height - startItem.transform[5];
        const width = (endItem.transform[4] + endItem.width) - x;
        const height = startItem.height;
        
        results.push({
          page: pageNum,
          text: contextText,
          matchText: lineText.substring(matchIndex, matchIndex + queryLower.length),
          boundingBox: { x, y: y - height, width, height }
        });
        
        searchIndex = matchIndex + 1;
      }
    }
    
    function renderSearchResults(results) {
      const container = document.getElementById('searchResults');
      
      if (results.length === 0) {
        const query = document.getElementById('searchInput').value;
        if (query.length >= 2) {
          container.innerHTML = '<div class="no-results">No results found</div>';
        } else {
          container.innerHTML = '';
        }
        return;
      }
      
      let html = '';
      results.slice(0, 50).forEach((result, index) => {
        html += '<div class="search-result-item" data-index="' + index + '">';
        html += '<div class="search-result-text">' + escapeHtml(result.text) + '</div>';
        html += '<div class="search-result-page">Page ' + result.page + '</div>';
        html += '</div>';
      });
      
      if (results.length > 50) {
        html += '<div class="search-status">' + results.length + ' matches found (showing first 50)</div>';
      } else {
        html += '<div class="search-status">' + results.length + ' match' + (results.length !== 1 ? 'es' : '') + ' found</div>';
      }
      
      container.innerHTML = html;
      
      container.querySelectorAll('.search-result-item').forEach(item => {
        item.onclick = () => {
          const index = parseInt(item.dataset.index);
          selectSearchResult(index);
        };
      });
    }
    
    function selectSearchResult(index) {
      if (index < 0 || index >= searchResults.length) return;
      
      activeResultIndex = index;
      const result = searchResults[index];
      
      // Update active state in UI
      document.querySelectorAll('.search-result-item').forEach((item, i) => {
        item.classList.toggle('active', i === index);
      });
      
      // Highlight the result
      clearAllHighlights();
      const pageInfo = pageData.find(p => p.pageNum === result.page);
      if (pageInfo) {
        const overlay = pageInfo.overlay;
        const highlight = document.createElement('div');
        highlight.className = 'entity-highlight';
        
        const heightPadding = 2;
        highlight.style.left = (result.boundingBox.x * scale) + 'px';
        highlight.style.top = ((result.boundingBox.y - heightPadding) * scale) + 'px';
        highlight.style.width = (result.boundingBox.width * scale) + 'px';
        highlight.style.height = ((result.boundingBox.height + heightPadding * 2) * scale) + 'px';
        
        overlay.appendChild(highlight);
      }
      
      navigateToPage(result.page);
    }
    
    function escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }
    
    document.getElementById('prevPage').onclick = () => navigateToPage(currentPage - 1);
    document.getElementById('nextPage').onclick = () => navigateToPage(currentPage + 1);
    document.getElementById('clearHighlights').onclick = clearAllHighlights;
    document.getElementById('searchBtn').onclick = toggleSearch;
    document.getElementById('closeSearch').onclick = closeSearch;
    
    // Search input handler with debounce
    let searchTimeout;
    document.getElementById('searchInput').oninput = (e) => {
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(() => {
        searchDocument(e.target.value);
      }, 200);
    };
    
    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      // Cmd/Ctrl + F to toggle search
      if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault();
        toggleSearch();
      }
      
      // Escape to close search
      if (e.key === 'Escape') {
        const overlay = document.getElementById('searchOverlay');
        if (!overlay.classList.contains('hidden')) {
          closeSearch();
        }
      }
      
      // Enter to go to next result
      if (e.key === 'Enter' && !document.getElementById('searchOverlay').classList.contains('hidden')) {
        e.preventDefault();
        if (searchResults.length > 0) {
          const nextIndex = (activeResultIndex + 1) % searchResults.length;
          selectSearchResult(nextIndex);
        }
      }
      
      // Arrow keys to navigate results
      if (e.key === 'ArrowDown' && !document.getElementById('searchOverlay').classList.contains('hidden')) {
        e.preventDefault();
        if (searchResults.length > 0) {
          const nextIndex = Math.min(activeResultIndex + 1, searchResults.length - 1);
          selectSearchResult(nextIndex);
          scrollResultIntoView(nextIndex);
        }
      }
      
      if (e.key === 'ArrowUp' && !document.getElementById('searchOverlay').classList.contains('hidden')) {
        e.preventDefault();
        if (searchResults.length > 0) {
          const nextIndex = Math.max(activeResultIndex - 1, 0);
          selectSearchResult(nextIndex);
          scrollResultIntoView(nextIndex);
        }
      }
    });
    
    function scrollResultIntoView(index) {
      const item = document.querySelector('.search-result-item[data-index="' + index + '"]');
      if (item) {
        item.scrollIntoView({ block: 'nearest' });
      }
    }
    
    document.getElementById('zoomIn').onclick = async () => {
      scale = Math.min(scale + 0.25, 3.0);
      document.getElementById('zoomLevel').textContent = Math.round(scale * 100) + '%';
      await renderAllPages();
    };
    
    document.getElementById('zoomOut').onclick = async () => {
      scale = Math.max(scale - 0.25, 0.5);
      document.getElementById('zoomLevel').textContent = Math.round(scale * 100) + '%';
      await renderAllPages();
    };
    
    window.addEventListener('message', event => {
      const message = event.data;
      switch (message.type) {
        case 'navigateToPage':
          clearAllHighlights();
          navigateToPage(message.page);
          break;
        case 'highlightEntity':
          highlightEntity(message.occurrences, message.firstPage);
          break;
        case 'clearHighlights':
          clearAllHighlights();
          break;
      }
    });
    
    loadPdf();
  </script>
</body>
</html>`;
  }
}
