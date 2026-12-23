"""Highlight eligibility is deliberately narrower than engine-review analysis."""

POSITIVE_TAGS = frozenset({"foundMate", "sacrifice", "onlyMove"})


def positive_highlight(item):
    return item.get("tag") in POSITIVE_TAGS
