export interface ThemeSearchAsset {
  id: string;
  localDateTime: Date;
}

export interface ThemeSearchPort {
  /** null when smart search is disabled or the embedding cannot be produced. Never throws. */
  resolveEmbedding(themeKey: string, query: string): Promise<string | null>;
  /**
  The assets of ONE album ordered by similarity, best first (Gallery fork, 2026-12-28, album memories
  B2: the pool is album membership, not one owner's library).
  */
  searchByEmbedding(params: {
    albumId: string;
    embedding: string;
    takenAfter: Date;
    takenBefore: Date;
    size: number;
  }): Promise<ThemeSearchAsset[]>;
}
