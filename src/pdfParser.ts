import * as fs from 'fs';
import * as path from 'path';
import { DocumentMetadata, MetadataItem, Entity, TextOccurrence, BoundingBox } from './types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfjsLib = require('pdfjs-dist/build/pdf.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nlp = require('compromise');

interface TextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

interface PageTextData {
  pageNum: number;
  width: number;
  height: number;
  items: Array<{
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }>;
  fullText: string;
  lines: string[];
}

export async function extractPdfMetadata(pdfPath: string): Promise<DocumentMetadata> {
  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  
  const fileName = path.basename(pdfPath);
  const pageDataList: PageTextData[] = [];
  
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.0 });
    const textContent = await page.getTextContent();
    
    const items: PageTextData['items'] = [];
    let fullText = '';
    
    for (const item of textContent.items) {
      const textItem = item as TextItem;
      if (!textItem.str) { continue; }
      
      const tx = textItem.transform;
      const x = tx[4];
      const y = viewport.height - tx[5];
      const fontSize = Math.sqrt(tx[0] * tx[0] + tx[1] * tx[1]);
      
      items.push({
        text: textItem.str,
        x: x,
        y: y,
        width: textItem.width,
        height: fontSize
      });
      
      fullText += textItem.str + ' ';
    }
    
    const lines = fullText.split(/\s{2,}|\n/).map(l => l.trim()).filter(l => l.length > 0);
    
    pageDataList.push({
      pageNum,
      width: viewport.width,
      height: viewport.height,
      items,
      fullText: fullText.trim(),
      lines
    });
  }
  
  const headingItems = extractHeadings(pageDataList);
  const entities = extractEntities(pageDataList);
  
  return {
    file: fileName,
    totalPages: pdf.numPages,
    items: headingItems,
    entities
  };
}

function extractHeadings(pages: PageTextData[]): MetadataItem[] {
  const items: MetadataItem[] = [];
  
  for (const page of pages) {
    for (let i = 0; i < page.lines.length; i++) {
      const line = page.lines[i];
      const lineNum = i + 1;
      
      if (isPillarHeading(line)) {
        items.push({
          type: 'heading',
          title: cleanTitle(line),
          page: page.pageNum,
          line: lineNum,
          coordinates: { x: 0, y: estimateYCoordinate(lineNum, page.lines.length, page.height) }
        });
        continue;
      }
      
      if (isMainHeading(line)) {
        items.push({
          type: 'heading',
          title: cleanTitle(line),
          page: page.pageNum,
          line: lineNum,
          coordinates: { x: 0, y: estimateYCoordinate(lineNum, page.lines.length, page.height) }
        });
        continue;
      }
      
      if (isSubheading(line, page.lines, i)) {
        items.push({
          type: 'subheading',
          title: cleanTitle(line),
          page: page.pageNum,
          line: lineNum,
          coordinates: { x: 0, y: estimateYCoordinate(lineNum, page.lines.length, page.height) }
        });
      }
    }
  }
  
  return items;
}

function extractEntities(pages: PageTextData[]): Entity[] {
  const entityMap = new Map<string, { type: Entity['type']; occurrences: TextOccurrence[] }>();
  
  for (const page of pages) {
    const doc = nlp(page.fullText);
    
    const topics = doc.topics().out('array') as string[];
    const nouns = doc.nouns().out('array') as string[];
    const organizations = doc.organizations().out('array') as string[];
    const people = doc.people().out('array') as string[];
    
    const processEntities = (names: string[], type: Entity['type']) => {
      for (const name of names) {
        const normalizedName = normalizeName(name);
        if (normalizedName.length < 3 || isStopWord(normalizedName)) { continue; }
        
        const occurrences = findOccurrences(normalizedName, page);
        if (occurrences.length === 0) { continue; }
        
        const key = normalizedName.toLowerCase();
        if (entityMap.has(key)) {
          entityMap.get(key)!.occurrences.push(...occurrences);
        } else {
          entityMap.set(key, { type, occurrences });
        }
      }
    };
    
    processEntities(organizations, 'organization');
    processEntities(people, 'person');
    processEntities(topics, 'topic');
    
    const keyPhrases = extractKeyPhrases(nouns);
    processEntities(keyPhrases, 'keyword');
  }
  
  const entities: Entity[] = [];
  for (const [name, data] of entityMap) {
    if (data.occurrences.length < 2) { continue; }
    
    const displayName = data.occurrences[0].text;
    const firstPage = Math.min(...data.occurrences.map(o => o.page));
    
    entities.push({
      name: displayName,
      type: data.type,
      occurrences: data.occurrences,
      firstPage
    });
  }
  
  entities.sort((a, b) => b.occurrences.length - a.occurrences.length);
  
  return entities.slice(0, 30);
}

function findOccurrences(searchTerm: string, page: PageTextData): TextOccurrence[] {
  const occurrences: TextOccurrence[] = [];
  const searchLower = searchTerm.toLowerCase();
  
  let currentLine = '';
  let lineItems: PageTextData['items'] = [];
  let lastY = -1;
  
  for (const item of page.items) {
    if (lastY !== -1 && Math.abs(item.y - lastY) > 5) {
      const matchResult = findMatchInLine(currentLine, lineItems, searchLower, page.pageNum);
      if (matchResult) {
        occurrences.push(matchResult);
      }
      currentLine = '';
      lineItems = [];
    }
    
    currentLine += item.text;
    lineItems.push(item);
    lastY = item.y;
  }
  
  if (currentLine) {
    const matchResult = findMatchInLine(currentLine, lineItems, searchLower, page.pageNum);
    if (matchResult) {
      occurrences.push(matchResult);
    }
  }
  
  return occurrences;
}

function findMatchInLine(
  line: string, 
  items: PageTextData['items'], 
  searchTerm: string, 
  pageNum: number
): TextOccurrence | null {
  const lineLower = line.toLowerCase();
  const matchIndex = lineLower.indexOf(searchTerm);
  
  if (matchIndex === -1) { return null; }
  
  if (items.length === 0) { return null; }
  
  let charCount = 0;
  let startItem = items[0];
  let endItem = items[items.length - 1];
  
  for (const item of items) {
    if (charCount <= matchIndex && charCount + item.text.length > matchIndex) {
      startItem = item;
    }
    if (charCount < matchIndex + searchTerm.length) {
      endItem = item;
    }
    charCount += item.text.length;
  }
  
  const boundingBox: BoundingBox = {
    x: startItem.x,
    y: startItem.y - startItem.height,
    width: (endItem.x + endItem.width) - startItem.x,
    height: Math.max(startItem.height, endItem.height)
  };
  
  const matchedText = line.substring(matchIndex, matchIndex + searchTerm.length);
  
  return {
    page: pageNum,
    boundingBox,
    text: matchedText
  };
}

function extractKeyPhrases(nouns: string[]): string[] {
  const phrases: string[] = [];
  const seen = new Set<string>();
  
  for (const noun of nouns) {
    const cleaned = noun.trim();
    if (cleaned.split(/\s+/).length >= 2 && cleaned.length <= 50) {
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        phrases.push(cleaned);
      }
    }
  }
  
  return phrases;
}

function normalizeName(name: string): string {
  return name.replace(/[^\w\s]/g, '').trim();
}

function isStopWord(word: string): boolean {
  const stopWords = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'been',
    'be', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
    'should', 'may', 'might', 'must', 'shall', 'can', 'need', 'dare', 'ought',
    'used', 'this', 'that', 'these', 'those', 'i', 'ii', 'iii', 'iv', 'v'
  ]);
  return stopWords.has(word.toLowerCase());
}

function isPillarHeading(line: string): boolean {
  return /^Pillar\s+[IVX]+:/i.test(line);
}

function isMainHeading(line: string): boolean {
  if (line.length < 3 || line.length > 100) { return false; }
  if (/^\d+$/.test(line)) { return false; }
  if (line === line.toUpperCase() && /^[A-Z\s']+$/.test(line) && line.length > 5) {
    return true;
  }
  if (/^(Introduction|Conclusion|Summary|Overview|Abstract)$/i.test(line)) {
    return true;
  }
  return false;
}

function isSubheading(line: string, lines: string[], index: number): boolean {
  if (line.length < 5 || line.length > 120) { return false; }
  if (/\.{3,}/.test(line)) { return false; }
  if (/^\d+\.\s+[A-Z]/.test(line)) { return true; }
  if (isTitleCase(line) && line.length < 80 && !line.includes('.') && !line.endsWith(',')) {
    const prevLine = index > 0 ? lines[index - 1] : '';
    const nextLine = index < lines.length - 1 ? lines[index + 1] : '';
    if (prevLine === '' || nextLine === '' || nextLine.length > line.length * 1.5) {
      return true;
    }
  }
  return false;
}

function isTitleCase(str: string): boolean {
  const words = str.split(/\s+/);
  const titleWords = words.filter(word => {
    if (word.length <= 3) { return true; }
    return /^[A-Z]/.test(word);
  });
  return titleWords.length / words.length > 0.6;
}

function cleanTitle(title: string): string {
  return title
    .replace(/\.{3,}.*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function estimateYCoordinate(lineNum: number, totalLines: number, pageHeight: number): number {
  const margin = 72;
  const contentHeight = pageHeight - (2 * margin);
  return margin + (lineNum / totalLines) * contentHeight;
}

export async function generateMetadataFile(pdfPath: string): Promise<string> {
  const metadata = await extractPdfMetadata(pdfPath);
  const dir = path.dirname(pdfPath);
  const baseName = path.basename(pdfPath, path.extname(pdfPath));
  const metadataPath = path.join(dir, `${baseName}.metadata.json`);
  
  fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
  return metadataPath;
}
