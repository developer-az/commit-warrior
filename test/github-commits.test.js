const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  buildCommitSearchQuery,
  repoFullNameFromIssue,
} = require("../src/github");

describe("commit counting helpers", () => {
  it("builds an all-time author search query by default", () => {
    assert.equal(buildCommitSearchQuery("developer-az"), "author:developer-az");
  });

  it("adds author-date bounds when a window is requested", () => {
    assert.equal(
      buildCommitSearchQuery("ada", { since: "2026-08-04", until: "2026-08-10" }),
      "author:ada author-date:2026-08-04..2026-08-10"
    );
  });

  it("parses owner/repo from issue search repository_url", () => {
    assert.equal(
      repoFullNameFromIssue({
        repository_url: "https://api.github.com/repos/kevinanielsen/go-fast-cdn",
      }),
      "kevinanielsen/go-fast-cdn"
    );
    assert.equal(repoFullNameFromIssue({}), "");
  });
});
