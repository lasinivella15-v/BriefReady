import type {
  CheckedRequirementCandidate,
  PersistedAnalysisResponse,
  PersistedReviewItem,
} from "../types/analysis";
import type { CandidateReviewItem } from "../types/review";

export function restoreReviewItems(
  persistedAnalysis: PersistedAnalysisResponse,
): CandidateReviewItem[] {
  const savedReviewItems = new Map(
    persistedAnalysis.reviewItems.map((item) => [item.temporaryId, item]),
  );

  return persistedAnalysis.extraction.candidates.map((candidate) => {
    const savedReview = savedReviewItems.get(candidate.temporaryId);
    if (!savedReview) {
      throw new Error("Saved review state does not match the analysis.");
    }

    return {
      candidate: {
        ...candidate,
        description: savedReview.editedDescription ?? candidate.description,
      },
      status: savedReview.status,
      reviewNote: savedReview.reviewNote ?? null,
    };
  });
}

export function toPersistedReviewItems(
  items: CandidateReviewItem[],
  originalCandidates: CheckedRequirementCandidate[],
): PersistedReviewItem[] {
  const originalDescriptions = new Map(
    originalCandidates.map((candidate) => [
      candidate.temporaryId,
      candidate.description,
    ]),
  );

  return items.map(({ candidate, status, reviewNote }) => {
    const persisted: PersistedReviewItem = {
      temporaryId: candidate.temporaryId,
      status,
      editedDescription:
        candidate.description === originalDescriptions.get(candidate.temporaryId)
          ? null
          : candidate.description,
    };
    if (reviewNote !== null && reviewNote !== undefined) {
      persisted.reviewNote = reviewNote;
    }
    return persisted;
  });
}
