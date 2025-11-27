import * as vscode from 'vscode';
import { MetadataItem } from './types';

export class PreviewEditorProvider implements vscode.CustomTextEditorProvider {
  public static readonly viewType = 'pdf-map.preview';

  private static activeWebview: vscode.WebviewPanel | undefined;

  constructor(private readonly context: vscode.ExtensionContext) {}

  public static getActiveWebview(): vscode.WebviewPanel | undefined {
    return PreviewEditorProvider.activeWebview;
  }

  public async resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): Promise<void> {
    PreviewEditorProvider.activeWebview = webviewPanel;

    webviewPanel.webview.options = {
      enableScripts: true,
    };

    const updateWebview = () => {
      webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview, document);
    };

    const changeDocumentSubscription = vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document.uri.toString() === document.uri.toString()) {
        updateWebview();
      }
    });

    webviewPanel.onDidDispose(() => {
      changeDocumentSubscription.dispose();
      if (PreviewEditorProvider.activeWebview === webviewPanel) {
        PreviewEditorProvider.activeWebview = undefined;
      }
    });

    webviewPanel.webview.onDidReceiveMessage(message => {
      switch (message.type) {
        case 'ready':
          console.log('Webview ready');
          break;
      }
    });

    updateWebview();
  }

  public static navigateTo(item: MetadataItem): void {
    const webview = PreviewEditorProvider.activeWebview;
    if (webview) {
      webview.webview.postMessage({
        type: 'navigateTo',
        line: item.line,
        coordinates: item.coordinates
      });
    }
  }

  private getHtmlForWebview(webview: vscode.Webview, document: vscode.TextDocument): string {
    const content = document.getText();
    const lines = content.split('\n');
    
    const htmlContent = lines.map((line, index) => {
      const lineNum = index + 1;
      let className = 'line';
      
      if (line.startsWith('# ')) {
        className += ' heading';
      } else if (line.startsWith('## ')) {
        className += ' subheading';
      } else if (line.startsWith('### ')) {
        className += ' subheading level-3';
      }
      
      const escapedLine = this.escapeHtml(line) || '&nbsp;';
      return `<div class="${className}" data-line="${lineNum}" id="line-${lineNum}">${escapedLine}</div>`;
    }).join('\n');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Document Preview</title>
  <style>
    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      background-color: var(--vscode-editor-background);
      padding: 20px;
      line-height: 1.6;
    }
    .line {
      padding: 2px 8px;
      border-radius: 3px;
      transition: background-color 0.3s ease;
    }
    .line.heading {
      font-size: 1.8em;
      font-weight: bold;
      margin-top: 24px;
      margin-bottom: 12px;
      color: var(--vscode-textLink-foreground);
    }
    .line.subheading {
      font-size: 1.4em;
      font-weight: bold;
      margin-top: 16px;
      margin-bottom: 8px;
      color: var(--vscode-textLink-activeForeground);
    }
    .line.subheading.level-3 {
      font-size: 1.2em;
    }
    .line.highlight {
      background-color: var(--vscode-editor-findMatchHighlightBackground);
      outline: 2px solid var(--vscode-editor-findMatchBorder);
    }
    .line-number {
      display: inline-block;
      width: 40px;
      color: var(--vscode-editorLineNumber-foreground);
      text-align: right;
      margin-right: 16px;
      user-select: none;
    }
  </style>
</head>
<body>
  <div id="content">
    ${htmlContent}
  </div>
  <script>
    const vscode = acquireVsCodeApi();
    
    vscode.postMessage({ type: 'ready' });

    window.addEventListener('message', event => {
      const message = event.data;
      switch (message.type) {
        case 'navigateTo':
          navigateToLine(message.line);
          break;
      }
    });

    function navigateToLine(lineNumber) {
      document.querySelectorAll('.line.highlight').forEach(el => {
        el.classList.remove('highlight');
      });

      const element = document.getElementById('line-' + lineNumber);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        element.classList.add('highlight');
        
        setTimeout(() => {
          element.classList.remove('highlight');
        }, 2000);
      }
    }
  </script>
</body>
</html>`;
  }

  private escapeHtml(text: string): string {
    const map: { [key: string]: string } = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, m => map[m]);
  }
}
