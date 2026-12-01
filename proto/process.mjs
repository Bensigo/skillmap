export const isProcess = (id) =>
  /^(superpowers|pstack|feature-dev|code-review|claude-md-management):/.test(id) ||
  ['brainstorming', 'grill-me', 'diagnose', 'to-issues', 'code-review', 'security-review', 'deep-research', 'anthropic-skills:deep-research', 'tdd', 'bensigo-ai-workflow'].includes(id);
