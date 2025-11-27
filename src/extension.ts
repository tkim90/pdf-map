import * as vscode from 'vscode';
import { PreviewEditorProvider } from './PreviewEditorProvider';
import { PdfPreviewProvider } from './PdfPreviewProvider';
import { NavigationTreeProvider } from './NavigationTreeProvider';
import { MetadataItem, Entity } from './types';
import { generateMetadataFile } from './pdfParser';

interface NavigationData {
	type: 'heading' | 'entity';
	item: MetadataItem | Entity;
}

export function activate(context: vscode.ExtensionContext) {
	console.log('PDF Map extension is now active');

	const navigationTreeProvider = new NavigationTreeProvider();
	const previewEditorProvider = new PreviewEditorProvider(context);
	const pdfPreviewProvider = new PdfPreviewProvider(context);

	context.subscriptions.push(
		vscode.window.registerCustomEditorProvider(
			PreviewEditorProvider.viewType,
			previewEditorProvider,
			{
				webviewOptions: { retainContextWhenHidden: true }
			}
		)
	);

	context.subscriptions.push(
		vscode.window.registerCustomEditorProvider(
			PdfPreviewProvider.viewType,
			pdfPreviewProvider,
			{
				webviewOptions: { retainContextWhenHidden: true }
			}
		)
	);

	// Listen for PDF documents being opened in custom editor
	context.subscriptions.push(
		pdfPreviewProvider.onDocumentOpened(uri => {
			navigationTreeProvider.setDocument(uri);
		})
	);

	context.subscriptions.push(
		vscode.window.registerTreeDataProvider('pdf-map.navigation', navigationTreeProvider)
	);

	context.subscriptions.push(
		vscode.commands.registerCommand('pdf-map.navigateTo', (navData: NavigationData, documentUri: vscode.Uri) => {
			const isPdf = documentUri.fsPath.toLowerCase().endsWith('.pdf');
			
			if (navData.type === 'entity') {
				const entity = navData.item as Entity;
				if (isPdf) {
					PdfPreviewProvider.navigateToEntity(entity);
				}
			} else {
				const heading = navData.item as MetadataItem;
				if (isPdf) {
					PdfPreviewProvider.navigateToHeading(heading);
				} else {
					PreviewEditorProvider.navigateTo(heading);
				}
			}
		})
	);

	context.subscriptions.push(
		vscode.commands.registerCommand('pdf-map.openPreview', async () => {
			const activeEditor = vscode.window.activeTextEditor;
			if (activeEditor) {
				await vscode.commands.executeCommand(
					'vscode.openWith',
					activeEditor.document.uri,
					PreviewEditorProvider.viewType
				);
			}
		})
	);

	context.subscriptions.push(
		vscode.commands.registerCommand('pdf-map.generateMetadata', async () => {
			const options: vscode.OpenDialogOptions = {
				canSelectMany: false,
				filters: { 'PDF Files': ['pdf'] },
				title: 'Select PDF file to generate metadata'
			};

			const fileUri = await vscode.window.showOpenDialog(options);
			if (fileUri && fileUri[0]) {
				try {
					const metadataPath = await generateMetadataFile(fileUri[0].fsPath);
					vscode.window.showInformationMessage(`Metadata generated: ${metadataPath}`);
				} catch (error) {
					vscode.window.showErrorMessage(`Failed to generate metadata: ${error}`);
				}
			}
		})
	);

	context.subscriptions.push(
		vscode.window.onDidChangeActiveTextEditor(editor => {
			if (editor) {
				const ext = editor.document.uri.fsPath.toLowerCase();
				if (ext.endsWith('.txt') || ext.endsWith('.md')) {
					navigationTreeProvider.setDocument(editor.document.uri);
				}
			}
		})
	);

	vscode.workspace.onDidOpenTextDocument(document => {
		const ext = document.uri.fsPath.toLowerCase();
		if (ext.endsWith('.txt') || ext.endsWith('.md') || ext.endsWith('.pdf')) {
			navigationTreeProvider.setDocument(document.uri);
		}
	});
}

export function deactivate() {}
