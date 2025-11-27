import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { DocumentMetadata, MetadataItem, Entity } from './types';

type TreeItemType = CategoryItem | NavigationItem | EntityItem;

export class CategoryItem extends vscode.TreeItem {
  constructor(
    public readonly label: string,
    public readonly categoryType: 'headings' | 'entities',
    public readonly documentUri: vscode.Uri
  ) {
    super(label, vscode.TreeItemCollapsibleState.Expanded);
    this.contextValue = 'category';
    this.iconPath = categoryType === 'headings' 
      ? new vscode.ThemeIcon('list-tree')
      : new vscode.ThemeIcon('tag');
  }
}

export class NavigationItem extends vscode.TreeItem {
  constructor(
    public readonly metadataItem: MetadataItem,
    public readonly documentUri: vscode.Uri
  ) {
    super(metadataItem.title, vscode.TreeItemCollapsibleState.None);

    this.description = `Page ${metadataItem.page}`;
    this.tooltip = `${metadataItem.type}: ${metadataItem.title}\nPage: ${metadataItem.page}, Line: ${metadataItem.line}`;

    switch (metadataItem.type) {
      case 'heading':
        this.iconPath = new vscode.ThemeIcon('symbol-class');
        break;
      case 'subheading':
        this.iconPath = new vscode.ThemeIcon('symbol-method');
        break;
      case 'chunk':
        this.iconPath = new vscode.ThemeIcon('symbol-field');
        break;
    }

    this.command = {
      command: 'pdf-map.navigateTo',
      title: 'Navigate to',
      arguments: [{ type: 'heading', item: this.metadataItem }, this.documentUri]
    };
  }
}

export class EntityItem extends vscode.TreeItem {
  constructor(
    public readonly entity: Entity,
    public readonly documentUri: vscode.Uri
  ) {
    super(entity.name, vscode.TreeItemCollapsibleState.None);

    const occurrenceCount = entity.occurrences.length;
    this.description = `${occurrenceCount} occurrence${occurrenceCount !== 1 ? 's' : ''} - Page ${entity.firstPage}`;
    this.tooltip = `${entity.type}: ${entity.name}\nFirst appears on page ${entity.firstPage}\n${occurrenceCount} total occurrences`;

    switch (entity.type) {
      case 'topic':
        this.iconPath = new vscode.ThemeIcon('lightbulb');
        break;
      case 'keyword':
        this.iconPath = new vscode.ThemeIcon('key');
        break;
      case 'person':
        this.iconPath = new vscode.ThemeIcon('person');
        break;
      case 'organization':
        this.iconPath = new vscode.ThemeIcon('organization');
        break;
      case 'concept':
        this.iconPath = new vscode.ThemeIcon('symbol-keyword');
        break;
    }

    this.command = {
      command: 'pdf-map.navigateTo',
      title: 'Navigate to entity',
      arguments: [{ type: 'entity', item: this.entity }, this.documentUri]
    };
  }
}

export class NavigationTreeProvider implements vscode.TreeDataProvider<TreeItemType> {
  private _onDidChangeTreeData: vscode.EventEmitter<TreeItemType | undefined | null | void> = new vscode.EventEmitter<TreeItemType | undefined | null | void>();
  readonly onDidChangeTreeData: vscode.Event<TreeItemType | undefined | null | void> = this._onDidChangeTreeData.event;

  private currentDocumentUri: vscode.Uri | undefined;
  private metadata: DocumentMetadata | undefined;

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  setDocument(uri: vscode.Uri | undefined): void {
    this.currentDocumentUri = uri;
    if (uri) {
      this.loadMetadata(uri);
    } else {
      this.metadata = undefined;
    }
    this.refresh();
  }

  private loadMetadata(documentUri: vscode.Uri): void {
    const documentPath = documentUri.fsPath;
    const dir = path.dirname(documentPath);
    const baseName = path.basename(documentPath, path.extname(documentPath));
    const metadataPath = path.join(dir, `${baseName}.metadata.json`);

    try {
      if (fs.existsSync(metadataPath)) {
        const content = fs.readFileSync(metadataPath, 'utf-8');
        this.metadata = JSON.parse(content) as DocumentMetadata;
      } else {
        this.metadata = undefined;
      }
    } catch (error) {
      console.error('Error loading metadata:', error);
      this.metadata = undefined;
    }
  }

  getTreeItem(element: TreeItemType): vscode.TreeItem {
    return element;
  }

  getChildren(element?: TreeItemType): Thenable<TreeItemType[]> {
    if (!this.metadata || !this.currentDocumentUri) {
      return Promise.resolve([]);
    }

    if (!element) {
      const categories: CategoryItem[] = [];
      
      if (this.metadata.items && this.metadata.items.length > 0) {
        categories.push(new CategoryItem('Headings', 'headings', this.currentDocumentUri));
      }
      
      if (this.metadata.entities && this.metadata.entities.length > 0) {
        categories.push(new CategoryItem('Key Entities', 'entities', this.currentDocumentUri));
      }
      
      return Promise.resolve(categories);
    }

    if (element instanceof CategoryItem) {
      if (element.categoryType === 'headings') {
        const items = this.metadata.items.map(
          item => new NavigationItem(item, this.currentDocumentUri!)
        );
        return Promise.resolve(items);
      } else if (element.categoryType === 'entities') {
        const items = (this.metadata.entities || []).map(
          entity => new EntityItem(entity, this.currentDocumentUri!)
        );
        return Promise.resolve(items);
      }
    }

    return Promise.resolve([]);
  }
}
