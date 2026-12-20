import { describe, expect, it } from 'vitest';
import { renderPrompt } from './prompts.js';

describe('renderPrompt', () => {
  it('fills every placeholder and applies the ponytail skill', () => {
    const prompt = renderPrompt('implementation', { title: 'Add login', description: 'Use {{tokens}}', plan: '1. Form' });
    expect(prompt).toContain('Apply the `ponytail` skill at level `full`.');
    expect(prompt).toContain('Task: Add login\nDescription: Use {{tokens}}');
    expect(prompt).toContain('## Approved plan\n\n1. Form');
  });

  it('throws on a placeholder without a value', () => {
    expect(() => renderPrompt('implementation', { title: 'Add login', description: '' })).toThrow('prompt implementation needs {{plan}}');
  });

  it.each([
    ['planning', 'ponytail', { title: 't', description: 'd' }],
    ['verify-fix', 'ponytail', { check: 'c', output: 'o', attempt: 2, maxAttempts: 3 }],
    ['review', 'ponytail-review', { round: 1, pr: 'u', title: 't', description: 'd', decisions: 'None' }],
    ['review-fix', 'ponytail', { round: 1, pr: 'u', findings: 'f' }],
  ] as const)('renders %s with the %s skill', (name, skill, vars) => {
    const prompt = renderPrompt(name, vars);
    expect(prompt).toContain(`Apply the \`${skill}\` skill`);
    expect(prompt).not.toMatch(/\{\{\w+\}\}/);
  });
});
