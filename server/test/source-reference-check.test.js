import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSourceReference } from "../dist/utils/source-reference-check.js";

test("marks an incorrect quotation position without accepting it", () => {
  const inputText = "Customers can view products and place orders.";
  const sourceQuotation = "Customers can view products";
  const candidate = {
    temporaryId: "candidate-1",
    description: "Customers can view products.",
    category: "Functional Requirement",
    statementNature: "Explicit Statement",
    sourceQuotation,
    startPosition: 1,
    endPosition: 1 + sourceQuotation.length,
    explanation: "This is only test data.",
    unresolvedDetails: [],
    ambiguityForReview: null,
    requiresHumanReview: false,
  };

  assert.deepEqual(checkSourceReference(inputText, candidate), {
    quotation: "exact_match",
    positions: "does_not_match_quote",
  });
});

test("marks a fabricated quotation as not found", () => {
  const inputText = "Customers can view products.";
  const sourceQuotation = "Customers can pay online";
  const candidate = {
    temporaryId: "candidate-1",
    description: "Customers can pay online.",
    category: "Functional Requirement",
    statementNature: "Possible Interpretation",
    sourceQuotation,
    startPosition: 0,
    endPosition: sourceQuotation.length,
    explanation: "This is only test data.",
    unresolvedDetails: [],
    ambiguityForReview: null,
    requiresHumanReview: true,
  };

  assert.deepEqual(checkSourceReference(inputText, candidate), {
    quotation: "not_found",
    positions: "does_not_match_quote",
  });
});
