export function formatOpportunityScore(value: number): string {
  return String(Math.floor(value * 100) / 100);
}
