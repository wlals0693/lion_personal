import type { ComposeResult } from './compose-looks';
import type { PhotoAnalysis } from './garment-analysis';
import type { EvaluatedSnapshot } from './outfit-recovery';
import type { DesignGoal } from './purchase-design';
import type { Garment } from './types';

// Lives in the root wardrobe provider, not on disk or in cloud storage.
export type AnalysisSession = {
  outfitRequest?: {moods:string[];moodNote:string};
  outfit?: { snapshot: EvaluatedSnapshot; occasion: string; anchor?: string; offset: number; coverage: string; seconds: number; activeIndex?:number };
  purchase?: { product: Garment; composition: ComposeResult | null; analysis: PhotoAnalysis | null; designGoal: DesignGoal; wardrobeKey: string; comparison: number; lookIndex?:number };
};
