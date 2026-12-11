import type {
  RequirementCandidate,
  SourceReferenceCheck,
} from "../types/extraction.types.js";

export function checkSourceReference(
  originalInputText: string,
  candidate: RequirementCandidate,
): SourceReferenceCheck {
  const { sourceQuotation, startPosition, endPosition } = candidate;

  if (sourceQuotation === null) {
    return {
      quotation: "not_provided",
      positions:
        startPosition === null && endPosition === null
          ? "not_provided"
          : "does_not_match_quote",
    };
  }

  const quotationExists = originalInputText.includes(sourceQuotation);
  const positionsProvided =
    startPosition !== null && endPosition !== null;
  const positionsMatch =
    positionsProvided &&
    startPosition >= 0 &&
    endPosition > startPosition &&
    endPosition <= originalInputText.length &&
    originalInputText.slice(startPosition, endPosition) === sourceQuotation;

  return {
    quotation: quotationExists ? "exact_match" : "not_found",
    positions: !positionsProvided
      ? "not_provided"
      : positionsMatch
        ? "matches_quote"
        : "does_not_match_quote",
  };
}
