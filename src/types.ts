export interface Coordinates {
  x: number;
  y: number;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MetadataItem {
  type: 'heading' | 'subheading' | 'chunk';
  title: string;
  page: number;
  line: number;
  level?: number;
  coordinates?: Coordinates;
}

export interface TextOccurrence {
  page: number;
  boundingBox: BoundingBox;
  text: string;
}

export interface Entity {
  name: string;
  type: 'topic' | 'keyword' | 'person' | 'organization' | 'concept';
  occurrences: TextOccurrence[];
  firstPage: number;
}

export interface DocumentMetadata {
  file: string;
  totalPages?: number;
  items: MetadataItem[];
  entities: Entity[];
}
